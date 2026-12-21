import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { Db } from './db';
import { UserId } from './security';
import { parse } from './input';
import { createSchema, patchSchema } from './models';

const omit = { userId: true, createdAt: true, updatedAt: true } as const;

@Controller('applications')
export class Applications {
  constructor(private readonly db: Db) {}

  @Get()
  list(@UserId() userId: string) {
    return this.db.application.findMany({ where: { userId }, omit, orderBy: { updatedAt: 'desc' } });
  }

  @Get(':id')
  get(@UserId() userId: string, @Param('id') id: string) {
    return this.db.application.findUniqueOrThrow({ where: { id, userId }, omit });
  }

  @Post()
  add(@UserId() userId: string, @Body() body: unknown) {
    return this.db.application.create({ data: { ...parse(createSchema, body), userId }, omit });
  }

  @Patch(':id')
  update(@UserId() userId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.db.application.update({ where: { id, userId }, data: parse(patchSchema, body), omit });
  }

  @Delete(':id')
  async remove(@UserId() userId: string, @Param('id') id: string) {
    await this.db.application.delete({ where: { id, userId } });
    return { ok: true };
  }
}
