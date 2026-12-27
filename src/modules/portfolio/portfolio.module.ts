import { Module } from '@nestjs/common';
import { AdminPortfolioController, PublicPortfolioController } from './portfolio.controller';
import { PortfolioService } from './portfolio.service';

@Module({
  controllers: [PublicPortfolioController, AdminPortfolioController],
  providers: [PortfolioService],
})
export class PortfolioModule {}
