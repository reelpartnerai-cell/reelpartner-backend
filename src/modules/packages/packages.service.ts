import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Package } from '@prisma/client';
import { slugify } from '../../common/utils/slugify';
import { PrismaService } from '../../database/prisma.service';
import { CreatePackageDto, UpdatePackageDto } from './dto/package.dto';

/** Public shape: no internal identifiers, price as a plain number. */
const toPublic = (p: Package) => ({
  slug: p.slug,
  name: p.name,
  description: p.description,
  price: Number(p.price),
  currency: p.currency,
  packageType: p.packageType,
  numberOfVideos: p.numberOfVideos,
  features: p.features as string[],
  isRecommended: p.isRecommended,
});

const toAdmin = (p: Package) => ({ ...toPublic(p), id: p.id, isActive: p.isActive, displayOrder: p.displayOrder, createdAt: p.createdAt, updatedAt: p.updatedAt });

@Injectable()
export class PackagesService {
  constructor(private readonly prisma: PrismaService) {}

  async listActive() {
    const rows = await this.prisma.package.findMany({ where: { isActive: true }, orderBy: [{ displayOrder: 'asc' }, { price: 'asc' }] });
    return rows.map(toPublic);
  }

  async listAll() {
    const rows = await this.prisma.package.findMany({ orderBy: [{ displayOrder: 'asc' }, { price: 'asc' }] });
    return rows.map(toAdmin);
  }

  findActiveBySlug(slug: string) {
    return this.prisma.package.findFirst({ where: { slug, isActive: true } });
  }

  async create(dto: CreatePackageDto) {
    const slug = dto.slug ?? slugify(dto.name);
    if (await this.prisma.package.findUnique({ where: { slug } })) throw new ConflictException(`A package with slug "${slug}" already exists`);
    const row = await this.prisma.package.create({
      data: {
        name: dto.name.trim(), slug, description: dto.description, price: dto.price, currency: dto.currency ?? 'USD',
        packageType: dto.packageType, numberOfVideos: dto.numberOfVideos, features: dto.features,
        isRecommended: dto.isRecommended ?? false, isActive: dto.isActive ?? true, displayOrder: dto.displayOrder ?? 0,
      },
    });
    return toAdmin(row);
  }

  async update(id: string, dto: UpdatePackageDto) {
    if (!(await this.prisma.package.findUnique({ where: { id } }))) throw new NotFoundException('Package not found');
    const row = await this.prisma.package.update({ where: { id }, data: dto });
    return toAdmin(row);
  }
}
