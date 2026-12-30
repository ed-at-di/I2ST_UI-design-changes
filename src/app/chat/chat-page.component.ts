import { Component } from '@angular/core';
import { Router } from '@angular/router';

import { ChatSessionService } from '@/core/chat/chat-session.service';
import { RuntimeChatScreenComponent } from '@/runtime-chat-screen/runtime-chat-screen.component';

@Component({
  selector: 'app-chat-page',
  standalone: true,
  imports: [RuntimeChatScreenComponent],
  templateUrl: './chat-page.component.html',
  styleUrl: './chat-page.component.css',
})
export class ChatPageComponent {
  constructor(readonly chatSession: ChatSessionService, private readonly router: Router) {}

  onInputChange(value: string): void {
    this.chatSession.input = value;
  }

  onSendTurn(): void {
    this.chatSession.sendTurn();
  }

  onExportScenario(): void {
    this.chatSession.exportScenarioExcel();
  }

  async onEndSession(): Promise<void> {
    if (this.chatSession.hasNextStage) {
      await this.chatSession.advanceToNextStage();
      return;
    }
    const reportId = await this.chatSession.endSessionWithReview();
    if (reportId) await this.router.navigate(['/review', reportId]);
  }
}
