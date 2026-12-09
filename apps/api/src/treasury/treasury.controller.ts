import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  CreateAdjustmentSchema,
  CreateTransferSchema,
  IDEMPOTENCY_HEADER,
  IdempotencyKeySchema,
  UpdateTreasuryConfigSchema,
  type CreateAdjustment,
  type CreateTransfer,
  type JwtAccessPayload,
  type TreasuryAnchorDate,
  type TreasuryConfig,
  type TreasuryMonthFlow,
  type TreasuryMovement,
  type TreasurySummary,
  type UpdateTreasuryConfig,
} from '@pos-tercos/types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AdminAccess, OnlyDueno } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TreasuryFlowService } from './treasury-flow.service';
import { TreasuryService } from './treasury.service';

/** Valida (si vino) el header Idempotency-Key; undefined si ausente. */
function parseIdemKey(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return IdempotencyKeySchema.safeParse(raw).success ? raw : undefined;
}

/** Tesorería — control de caja de dos bolsillos. Dueño-only. */
@Controller('treasury')
@OnlyDueno()
export class TreasuryController {
  constructor(
    private readonly treasury: TreasuryService,
    private readonly flow: TreasuryFlowService,
  ) {}

  @Get('summary')
  getSummary(): Promise<TreasurySummary> {
    return this.treasury.getSummary();
  }

  /** Flujo del mes: con cuánto arrancó, qué entró, en qué se fue. Solo lectura. */
  @Get('month-flow')
  getMonthFlow(
    @Query('year') year?: string,
    @Query('month') month?: string,
  ): Promise<TreasuryMonthFlow> {
    const { y, m } = parseYearMonth(year, month);
    return this.flow.getMonthFlow(y, m);
  }

  @Get('config')
  getConfig(): Promise<TreasuryConfig> {
    return this.treasury.getConfig();
  }

  /**
   * Solo la fecha de corte, SIN saldos. AdminAccess (pisa el OnlyDueno de la
   * clase): la usa el modal de facturas para avisar "fecha anterior al corte"
   * al registrar un pago, sin exponer datos financieros al admin operativo.
   */
  @AdminAccess()
  @Get('anchor-date')
  async getAnchorDate(): Promise<TreasuryAnchorDate> {
    const cfg = await this.treasury.getConfig();
    return { anchorDate: cfg.anchorDate };
  }

  @Patch('config')
  updateConfig(
    @Body(new ZodValidationPipe(UpdateTreasuryConfigSchema)) body: UpdateTreasuryConfig,
    @CurrentUser() actor: JwtAccessPayload,
  ): Promise<TreasuryConfig> {
    return this.treasury.updateConfig(body, actor.sub);
  }

  @Get('movements')
  listMovements(@Query('limit') limit?: string): Promise<TreasuryMovement[]> {
    const n = limit ? Math.min(Math.max(Number(limit) || 100, 1), 500) : 100;
    return this.treasury.listMovements(n);
  }

  @Post('transfer')
  createTransfer(
    @Body(new ZodValidationPipe(CreateTransferSchema)) body: CreateTransfer,
    @CurrentUser() actor: JwtAccessPayload,
    @Headers(IDEMPOTENCY_HEADER) idemKey?: string,
  ): Promise<TreasuryMovement> {
    return this.treasury.createTransfer(body, actor.sub, parseIdemKey(idemKey));
  }

  @Post('adjustment')
  createAdjustment(
    @Body(new ZodValidationPipe(CreateAdjustmentSchema)) body: CreateAdjustment,
    @CurrentUser() actor: JwtAccessPayload,
    @Headers(IDEMPOTENCY_HEADER) idemKey?: string,
  ): Promise<TreasuryMovement> {
    return this.treasury.createAdjustment(body, actor.sub, parseIdemKey(idemKey));
  }

  @Post('movements/:id/void')
  voidMovement(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: JwtAccessPayload,
  ): Promise<void> {
    return this.treasury.voidMovement(id, actor.sub);
  }
}

/**
 * ?year=&month= del flujo del mes. Sin validar, `month=13` rebalsaría en
 * silencio a enero del año siguiente (rollover de `new Date`).
 */
function parseYearMonth(
  year: string | undefined,
  month: string | undefined,
): { y: number; m: number } {
  const now = new Date();
  const y = year === undefined ? now.getFullYear() : Number(year);
  const m = month === undefined ? now.getMonth() + 1 : Number(month);
  if (!Number.isInteger(y) || y < 2020 || y > 2100) {
    throw new BadRequestException('El año no es válido.');
  }
  if (!Number.isInteger(m) || m < 1 || m > 12) {
    throw new BadRequestException('El mes debe estar entre 1 y 12.');
  }
  return { y, m };
}
