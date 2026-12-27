import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AdminUploadsController, UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

@Module({
  imports: [JwtModule.register({})],
  controllers: [UploadsController, AdminUploadsController],
  providers: [UploadsService],
  exports: [UploadsService],
})
export class UploadsModule {}
