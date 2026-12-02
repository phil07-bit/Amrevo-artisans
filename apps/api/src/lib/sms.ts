export interface SmsSender { send(to: string, body: string): Promise<void> }

/** Development sender: logs instead of sending. Keeps the last message per number for tests. */
export class ConsoleSms implements SmsSender {
  readonly last = new Map<string, string>();
  constructor(private readonly quiet = false) {}
  async send(to: string, body: string) {
    this.last.set(to, body);
    if (!this.quiet) console.log(`[sms → ${to}] ${body}`);
  }
}
