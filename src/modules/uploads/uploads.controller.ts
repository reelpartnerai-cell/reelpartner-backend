import {
  Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors, NotFoundException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { Public, RawResponse, ResponseMessage, Roles } from '../../common/decorators';
import { MB } from '../../common/upload-rules';
import { LocalStorageProvider } from '../../integrations/storage/local-storage.provider';
import { EnquirySignatureDto, PortfolioSignatureDto } from './dto/upload.dto';
import { UploadsService } from './uploads.service';

@ApiTags('Uploads')
@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly uploads: UploadsService,
    private readonly local: LocalStorageProvider,
  ) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('signature')
  @HttpCode(200)
  @ResponseMessage('Upload authorised')
  signature(@Body() dto: EnquirySignatureDto) {
    return this.uploads.createEnquirySignature(dto);
  }

  /** Development storage adapter only: receives the file the browser would otherwise send to Cloudinary. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('local/:token')
  @HttpCode(201)
  @ResponseMessage('File uploaded')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 100 * MB, files: 1 } }))
  async receive(@Param('token') token: string, @UploadedFile() file: Express.Multer.File | undefined) {
    await this.local.receiveUpload(token, file);
  }

  /** Streams a private local file for a short-lived signed link (development adapter). */
  @Public()
  @RawResponse()
  @Get('local/download')
  async download(@Query('token') token: string, @Res({ passthrough: true }) res: Response) {
    if (!token) throw new NotFoundException();
    const { stream, mimeType, fileName } = await this.local.openDownload(token);
    res.set({
      'Content-Type': mimeType,
      'Content-Disposition': `inline; filename="${encodeURIComponent(fileName)}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(stream);
  }
}

@ApiTags('Admin / Uploads')
@ApiCookieAuth()
@Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
@Controller('admin')
export class AdminUploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post('uploads/signature')
  @HttpCode(200)
  @ResponseMessage('Upload authorised')
  portfolioSignature(@Body() dto: PortfolioSignatureDto) {
    return this.uploads.createPortfolioSignature(dto);
  }

  @Get('assets/:id/access-url')
  @ResponseMessage('Temporary access URL generated')
  accessUrl(@Param('id', ParseUUIDPipe) id: string) {
    return this.uploads.getAdminAccessUrl(id);
  }
}
