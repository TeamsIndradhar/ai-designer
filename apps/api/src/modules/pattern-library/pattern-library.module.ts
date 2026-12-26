import { Module } from '@nestjs/common';

import { PatternLibraryController } from './pattern-library.controller.js';
import { PatternLibraryService } from './pattern-library.service.js';

/**
 * Pattern library (ADR-078): owns `pattern_library_items` — saved garments and parts with their
 * pieces, private or shared, searchable by words and style facets. The analysis module saves every
 * AI-generated pattern here and starts designs from saved garments.
 */
@Module({
  controllers: [PatternLibraryController],
  providers: [PatternLibraryService],
  exports: [PatternLibraryService],
})
export class PatternLibraryModule {}
