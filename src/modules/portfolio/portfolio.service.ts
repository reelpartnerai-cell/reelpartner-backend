import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Portfolio, Prisma } from '@prisma/client';
import { Paginated } from '../../common/interfaces/paginated';
import { slugify } from '../../common/utils/slugify';
import { PrismaService } from '../../database/prisma.service';
import { CreatePortfolioDto, PortfolioQueryDto, UpdatePortfolioDto } from './dto/portfolio.dto';

const toPublic = (p: Portfolio) => ({
  slug: p.slug, title: p.title, description: p.description, industry: p.industry, category: p.category,
  thumbnailUrl: p.thumbnailUrl, videoUrl: p.videoUrl, duration: p.duration, isConcept: p.isConcept, isFeatured: p.isFeatured,
});

@Injectable()
export class PortfolioService {
  constructor(private readonly prisma: PrismaService) {}

  async listPublished(q: PortfolioQueryDto) {
    const where: Prisma.PortfolioWhereInput = { isPublished: true, ...(q.industry && { industry: q.industry }), ...(q.featured && { isFeatured: true }) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.portfolio.findMany({ where, orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.limit, take: q.limit }),
      this.prisma.portfolio.count({ where }),
    ]);
    return new Paginated(rows.map(toPublic), total, q.page, q.limit);
  }

  async getPublishedBySlug(slug: string) {
    const row = await this.prisma.portfolio.findFirst({ where: { slug, isPublished: true } });
    if (!row) throw new NotFoundException('Portfolio item not found');
    return toPublic(row);
  }

  async listAll(q: PortfolioQueryDto) {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.portfolio.findMany({ orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.limit, take: q.limit }),
      this.prisma.portfolio.count(),
    ]);
    return new Paginated(rows, total, q.page, q.limit);
  }

  async create(dto: CreatePortfolioDto) {
    const slug = dto.slug ?? slugify(dto.title);
    if (await this.prisma.portfolio.findUnique({ where: { slug } })) throw new ConflictException(`A portfolio item with slug "${slug}" already exists`);
    return this.prisma.portfolio.create({ data: { ...dto, slug } });
  }

  async update(id: string, dto: UpdatePortfolioDto) {
    await this.ensureExists(id);
    return this.prisma.portfolio.update({ where: { id }, data: dto });
  }

  async remove(id: string) {
    await this.ensureExists(id);
    await this.prisma.portfolio.delete({ where: { id } });
  }

  private async ensureExists(id: string) {
    if (!(await this.prisma.portfolio.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Portfolio item not found');
  }
}
