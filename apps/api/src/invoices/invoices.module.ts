import { Module } from '@nestjs/common';
import { LLMModule } from '../adapters/llm/llm.module';
import { StorageModule } from '../adapters/storage/storage.module';
import { InventoryModule } from '../inventory/inventory.module';
import { SuppliersModule } from '../suppliers/suppliers.module';
import { InvoiceBrowseService } from './invoice-browse.service';
import { InvoiceDraftsService } from './invoice-drafts.service';
import { InvoicePaymentsService } from './invoice-payments.service';
import { InvoiceVoidService } from './invoice-void.service';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { SupplierPurchaseStatsService } from './supplier-purchase-stats.service';

@Module({
  imports: [LLMModule, StorageModule, SuppliersModule, InventoryModule],
  controllers: [InvoicesController],
  providers: [
    InvoicesService,
    InvoicePaymentsService,
    InvoiceDraftsService,
    InvoiceVoidService,
    InvoiceBrowseService,
    SupplierPurchaseStatsService,
  ],
  exports: [InvoicesService],
})
export class InvoicesModule {}
