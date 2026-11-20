import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module.js';
import { DesignsModule } from '../designs/designs.module.js';

import {
  DesignPatternEditsController,
  PatternEditsController,
} from './pattern-edits.controller.js';
import { PatternEditsService } from './pattern-edits.service.js';

/**
 * Sketch → AI pattern changes (ADR-082): owns `pattern_edits`. The worker turns the marks into a
 * proposal (`pattern.edit`); the editor applies an accepted one as design operations.
 */
@Module({
  imports: [AiModule, DesignsModule],
  controllers: [DesignPatternEditsController, PatternEditsController],
  providers: [PatternEditsService],
})
export class PatternEditsModule {}
