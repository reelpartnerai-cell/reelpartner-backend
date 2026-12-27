import { Module } from '@nestjs/common';
import { PackagesModule } from '../packages/packages.module';
import { UploadsModule } from '../uploads/uploads.module';
import { AdminDashboardController, AdminEnquiriesController, PublicEnquiriesController } from './enquiries.controller';
import { EnquiriesService } from './enquiries.service';

@Module({
  imports: [PackagesModule, UploadsModule],
  controllers: [PublicEnquiriesController, AdminEnquiriesController, AdminDashboardController],
  providers: [EnquiriesService],
})
export class EnquiriesModule {}
