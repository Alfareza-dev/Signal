import { Global, Module } from '@nestjs/common';
import { OwnershipService } from './ownership.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService, OwnershipService],
  exports: [PrismaService, OwnershipService],
})
export class PrismaModule {}
