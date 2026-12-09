import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  CloseShiftSchema,
  CreateCashMovementSchema,
  CreateDeliveryPayoutSchema,
  OpenShiftSchema,
  SyncOfflineShiftOpenSchema,
  UpdateCashMovementSchema,
  ShiftStatusEnum,
  type AiSummary,
  type CashMovement,
  type CloseShift,
  type CreateCashMovement,
  type CreateDeliveryPayout,
  type CurrentShiftStatus,
  type ExpectedCash,
  type OpenShift,
  type Shift,
  type SyncOfflineShiftOpen,
  type SyncOfflineShiftOpenResponse,
  type UpdateCashMovement,
  type ShiftSessionDetail,
  type ShiftProductsSold,
  type ShiftProductsSoldTicket,
} from '@pos-tercos/types';
import type { JwtAccessPayload } from '@pos-tercos/types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CashierAccess, OnlyDueno } from '../auth/decorators/roles.decorator';
import { localMidnightOfYmd, ymdLocal } from '../common/local-dates';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ShiftProductsSoldService } from './shift-products-sold.service';
import { ShiftsService } from './shifts.service';

// La supervisión de cajas AJENAS (ver los Z-report de otro cajero, reabrir una
// caja cerrada) es SOLO del Dueño. Un cajero solo VE su propia caja. Decisión
// 2026-06-25.
const OVERSIGHT_ROLES = new Set(['DUENO']);
// Roles que pueden ver costos/ganancias (mismo alcance que @AdminAccess).
const COST_VISIBLE_ROLES = new Set(['ADMIN_OPERATIVO', 'DUENO']);

// CERRAR la caja del día (incluso si la abrió otro) sí lo puede hacer el
// encargado operativo: en la práctica es quien hace el cierre. No le da lectura
// de Z-reports ajenos ni reopen. Decisión 2026-06-25.
const CLOSE_ANY_ROLES = new Set(['ADMIN_OPERATIVO', 'DUENO']);

@Controller('shifts')
export class ShiftsController {
  constructor(
    private readonly shifts: ShiftsService,
    private readonly productsSold: ShiftProductsSoldService,
  ) {}

  @CashierAccess()
  @Post('open')
  open(
    @CurrentUser() user: JwtAccessPayload,
    @Body(new ZodValidationPipe(OpenShiftSchema)) body: OpenShift,
  ): Promise<Shift> {
    return this.shifts.open(body, user.sub);
  }

  /** B.4b: sincroniza una apertura de caja hecha OFFLINE (idempotente por localId). */
  @CashierAccess()
  @Post('sync-offline-open')
  syncOfflineOpen(
    @CurrentUser() user: JwtAccessPayload,
    @Body(new ZodValidationPipe(SyncOfflineShiftOpenSchema)) body: SyncOfflineShiftOpen,
  ): Promise<SyncOfflineShiftOpenResponse> {
    return this.shifts.syncOfflineOpen(body, user.sub);
  }

  /** FASE 11.A: cierre del turno + cálculo expectedCash + diff. */
  @CashierAccess()
  @Post(':id/close')
  close(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(CloseShiftSchema)) body: CloseShift,
  ): Promise<Shift> {
    return this.shifts.close(id, body, user.sub, CLOSE_ANY_ROLES.has(user.role));
  }

  /** Registra una entrada/salida de efectivo en la caja (aparte de ventas). */
  @CashierAccess()
  @Post(':id/cash-movements')
  async addCashMovement(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(CreateCashMovementSchema)) body: CreateCashMovement,
  ): Promise<CashMovement> {
    // Antifraude: un cajero solo ajusta el efectivo de SU caja (el egreso baja el
    // expectedCash y podría enmascarar un faltante). El dueño puede sobre cualquiera.
    await this.assertShiftOwnership(user, id);
    return this.shifts.addCashMovement(id, body, user.sub);
  }

  @CashierAccess()
  @Get(':id/cash-movements')
  async cashMovements(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CashMovement[]> {
    // §2.14: los movimientos de una caja (montos + motivos) son de SU cajero.
    // Era el único endpoint de caja sin el check — cualquier cajero leía las
    // entradas/salidas de cajas ajenas. El dueño ve cualquiera.
    await this.assertShiftOwnership(user, id);
    return this.shifts.listCashMovements(id);
  }

  /** Corrige un movimiento mal registrado (solo con la caja abierta). */
  @CashierAccess()
  @Patch(':id/cash-movements/:movementId')
  async updateCashMovement(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('movementId', ParseUUIDPipe) movementId: string,
    @Body(new ZodValidationPipe(UpdateCashMovementSchema)) body: UpdateCashMovement,
  ): Promise<CashMovement> {
    await this.assertShiftOwnership(user, id);
    return this.shifts.updateCashMovement(id, movementId, body, user.sub);
  }

  /** Elimina un movimiento mal registrado (solo con la caja abierta). */
  @CashierAccess()
  @Delete(':id/cash-movements/:movementId')
  async deleteCashMovement(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('movementId', ParseUUIDPipe) movementId: string,
  ): Promise<void> {
    await this.assertShiftOwnership(user, id);
    return this.shifts.deleteCashMovement(id, movementId, user.sub);
  }

  /**
   * Domicilio que el cliente pagó por transferencia y el cajero pagó en
   * efectivo del cajón. Baja el efectivo esperado, sube el esperado de la
   * cuenta y traspasa Efectivo → Cuenta en tesorería, todo junto (§7.v71).
   */
  @CashierAccess()
  @Post(':id/delivery-payout')
  async addDeliveryPayout(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(CreateDeliveryPayoutSchema)) body: CreateDeliveryPayout,
  ): Promise<CashMovement[]> {
    // Mismo antifraude que los movimientos sueltos: un cajero solo ajusta el
    // efectivo de SU caja (la salida baja el esperado y podría tapar un faltante).
    await this.assertShiftOwnership(user, id);
    return this.shifts.addDeliveryPayout(id, body, user.sub);
  }

  /** Deshace un domicilio mal registrado, entero (solo con la caja abierta). */
  @CashierAccess()
  @Delete(':id/delivery-payout/:pairId')
  async deleteDeliveryPayout(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('pairId', ParseUUIDPipe) pairId: string,
  ): Promise<void> {
    await this.assertShiftOwnership(user, id);
    return this.shifts.deleteDeliveryPayout(id, pairId, user.sub);
  }

  /** Reabre una caja cerrada por error (solo Dueño). Conserva la sesión del día. */
  @OnlyDueno()
  @Post(':id/reopen')
  reopen(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Shift> {
    return this.shifts.reopen(id, user.sub);
  }

  @CashierAccess()
  @Get('current')
  current(@CurrentUser() user: JwtAccessPayload): Promise<Shift | null> {
    return this.shifts.getCurrent(user.sub);
  }

  /** Estado de caja para la UI: turno actual + si quedó abierto de un día previo. */
  @CashierAccess()
  @Get('current-status')
  currentStatus(@CurrentUser() user: JwtAccessPayload): Promise<CurrentShiftStatus> {
    return this.shifts.getCurrentStatus(user.sub);
  }

  /** Asistente de cierre (IA): explica el descuadre. Cajero: solo la suya. */
  @CashierAccess()
  @Get(':id/close-analysis')
  async closeAnalysis(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AiSummary> {
    await this.assertShiftOwnership(user, id);
    return this.shifts.analyzeClose(id);
  }

  @CashierAccess()
  @Get(':id/detail')
  async detail(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ShiftSessionDetail> {
    // La ganancia expone COSTOS: solo para roles admin/dueño, nunca al cajero.
    const includeMargin = COST_VISIBLE_ROLES.has(user.role);
    const detail = await this.shifts.getSessionDetail(id, includeMargin);
    if (!OVERSIGHT_ROLES.has(user.role) && detail.shift.cashierId !== user.sub) {
      throw new ForbiddenException('Solo puedes ver el detalle de tu propia caja.');
    }
    return detail;
  }

  /** Efectivo esperado en vivo (target del cierre). Cajero: solo su caja. */
  @CashierAccess()
  @Get(':id/expected-cash')
  async expectedCash(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ExpectedCash> {
    await this.assertShiftOwnership(user, id);
    return this.shifts.getExpectedCash(id);
  }

  /**
   * Lo vendido en el turno, en unidades y sin plata ("Hamburguesa TERCOS x10").
   * Con el turno abierto es un corte parcial. Cajero: solo su caja.
   */
  @CashierAccess()
  @Get(':id/products-sold')
  async getProductsSold(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ShiftProductsSold> {
    await this.assertShiftOwnership(user, id);
    return this.productsSold.getSummary(id);
  }

  /** El mismo resumen en bytes ESC/POS para el print-agent del mostrador. */
  @CashierAccess()
  @Get(':id/products-sold/escpos')
  async getProductsSoldTicket(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ShiftProductsSoldTicket> {
    await this.assertShiftOwnership(user, id);
    return this.productsSold.getTicket(id);
  }

  @CashierAccess()
  @Get(':id')
  async getById(
    @CurrentUser() user: JwtAccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Shift> {
    const shift = await this.shifts.getById(id);
    if (!OVERSIGHT_ROLES.has(user.role) && shift.cashierId !== user.sub) {
      throw new ForbiddenException('Solo puedes ver tu propia caja.');
    }
    return shift;
  }

  @CashierAccess()
  @Get()
  list(
    @CurrentUser() user: JwtAccessPayload,
    @Query('cashier_id') cashierId?: string,
    @Query('status') status?: string,
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<Shift[]> {
    const parsedStatus = status ? ShiftStatusEnum.parse(status) : undefined;
    // El cajero solo ve SUS cajas (no los Z-report de otros); solo el Dueño ve todas.
    const scopedCashier = OVERSIGHT_ROLES.has(user.role) ? cashierId : user.sub;
    const fromDate = from ? parseLocalDay('from', from) : undefined;
    // Bound exclusivo: el día `to` entra completo (hasta las 23:59:59.999).
    let toDate: Date | undefined;
    if (to) {
      toDate = parseLocalDay('to', to);
      toDate.setDate(toDate.getDate() + 1);
    }
    if (fromDate && toDate && fromDate >= toDate) {
      throw new BadRequestException("'from' debe ser <= 'to'");
    }
    return this.shifts.list({
      cashierId: scopedCashier,
      status: parsedStatus,
      limit: limit ? Math.min(Number(limit), 200) : undefined,
      from: fromDate,
      to: toDate,
    });
  }

  /** El cajero solo opera sobre su propia caja; solo el Dueño sobre cualquiera. */
  private async assertShiftOwnership(user: JwtAccessPayload, shiftId: string): Promise<void> {
    if (OVERSIGHT_ROLES.has(user.role)) return;
    const shift = await this.shifts.getById(shiftId);
    if (shift.cashierId !== user.sub) {
      throw new ForbiddenException('Solo puedes ver tu propia caja.');
    }
  }
}

/**
 * YYYY-MM-DD → medianoche LOCAL. `openedAt` es timestamp, así que la ventana
 * va en hora local (convención de `common/local-dates`). Inválido → 400 del
 * cliente, nunca un Invalid Date que Prisma convierta en 500.
 */
function parseLocalDay(label: string, value: string): Date {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? localMidnightOfYmd(value) : null;
  // Roundtrip: `new Date(2026, 12, 45)` NO es NaN — JS desborda en silencio a
  // otro mes. Solo comparando el YMD de vuelta se detecta la fecha irreal.
  if (!d || Number.isNaN(d.getTime()) || ymdLocal(d) !== value) {
    throw new BadRequestException(`Parámetro '${label}' inválido: ${value}`);
  }
  return d;
}
