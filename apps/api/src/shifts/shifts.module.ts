import { Module } from '@nestjs/common';
import { ProductCategoriesModule } from '../product-categories/product-categories.module';
import { RecipesModule } from '../recipes/recipes.module';
import { TreasuryModule } from '../treasury/treasury.module';
import { ShiftProductsSoldService } from './shift-products-sold.service';
import { ShiftsController } from './shifts.controller';
import { ShiftsService } from './shifts.service';

@Module({
  imports: [RecipesModule, TreasuryModule, ProductCategoriesModule],
  controllers: [ShiftsController],
  providers: [ShiftsService, ShiftProductsSoldService],
  exports: [ShiftsService],
})
export class ShiftsModule {}
