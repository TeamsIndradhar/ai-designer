import { Module } from '@nestjs/common';

import { AiActivityService } from './ai-activity.service.js';
import { AiCatalogService } from './ai-catalog.service.js';
import { AiUsageService } from './ai-usage.service.js';
import { AiController } from './ai.controller.js';

/** AI provider status and usage preflight (ADR-056). Owns `ai_usage_records`, `ai_provider_connections`, `ai_settings` (ADR-057) and `ai_calls` (ADR-088). */
@Module({
  controllers: [AiController],
  providers: [AiCatalogService, AiUsageService, AiActivityService],
  exports: [AiCatalogService, AiUsageService, AiActivityService],
})
export class AiModule {}
