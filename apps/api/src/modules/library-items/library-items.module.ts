import { Module } from '@nestjs/common';

import { AssetsModule } from '../assets/assets.module.js';

import { LibraryItemsController } from './library-items.controller.js';
import { LibraryItemsService } from './library-items.service.js';

/** Photo, fabric and material libraries (ADR-125): owns `library_items`. */
@Module({
  imports: [AssetsModule],
  controllers: [LibraryItemsController],
  providers: [LibraryItemsService],
})
export class LibraryItemsModule {}
