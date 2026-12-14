import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  AuthenticatedRequest,
  requireActorId,
} from '../prisma/ownership.service';
import { AiBackgroundJobService } from './ai-background-job.service';

@UseGuards(JwtAuthGuard)
@Controller()
export class AiJobsController {
  constructor(private readonly aiJobs: AiBackgroundJobService) {}

  @Get('versions/:versionId/ai-jobs/active')
  getActiveJobs(
    @Param('versionId') versionId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.aiJobs.getActiveJobsForVersion(versionId, requireActorId(req));
  }

  @Get('versions/:versionId/ai-jobs/:jobId')
  getJobStatus(
    @Param('versionId') versionId: string,
    @Param('jobId') jobId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.aiJobs.getJob(versionId, jobId, requireActorId(req));
  }

  @Post('versions/:versionId/ai-jobs/:jobId/cancel')
  cancelJob(
    @Param('versionId') versionId: string,
    @Param('jobId') jobId: string,
    @Req() req: AuthenticatedRequest
  ) {
    return this.aiJobs.cancelJob(versionId, jobId, requireActorId(req));
  }
}
