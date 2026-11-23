import { Module } from '@nestjs/common';

import { DesignsModule } from '../designs/designs.module.js';

import { EditorMessagesController } from './editor-messages.controller.js';
import { EditorMessagesService } from './editor-messages.service.js';

/** Editor messages (owner request R3). Owns `editor_messages`. */
@Module({
  imports: [DesignsModule],
  controllers: [EditorMessagesController],
  providers: [EditorMessagesService],
})
export class EditorMessagesModule {}
