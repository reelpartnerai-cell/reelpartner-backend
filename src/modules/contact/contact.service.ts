import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Paginated } from '../../common/interfaces/paginated';
import { PrismaService } from '../../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ContactQueryDto, CreateContactDto, UpdateContactStatusDto } from './dto/contact.dto';

@Injectable()
export class ContactService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(dto: CreateContactDto) {
    const msg = await this.prisma.contactMessage.create({
      data: { ...dto, notifications: { create: this.notifications.contactOutbox() } },
    });
    this.notifications.dispatchFor({ contactMessageId: msg.id }).catch(() => undefined); // retried by cron
    return { received: true };
  }

  async list(q: ContactQueryDto) {
    const where: Prisma.ContactMessageWhereInput = q.status ? { status: q.status } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.contactMessage.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
      this.prisma.contactMessage.count({ where }),
    ]);
    return new Paginated(rows, total, q.page, q.limit);
  }

  async updateStatus(id: string, dto: UpdateContactStatusDto) {
    if (!(await this.prisma.contactMessage.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Message not found');
    return this.prisma.contactMessage.update({ where: { id }, data: { status: dto.status } });
  }
}
