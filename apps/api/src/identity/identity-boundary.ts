import { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestIdentity } from './request-context';
import { WorkspaceGuard } from './workspace.guard';

export function installIdentityBoundary(app: INestApplication) {
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'private, no-store');
    requestIdentity.run({}, next);
  });
  app.useGlobalGuards(app.get(WorkspaceGuard));
}
