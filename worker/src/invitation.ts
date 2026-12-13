import { DurableObject } from "cloudflare:workers";

const ttl = 5 * 60 * 1000;

// One row holds the whole invitation. The relay cannot read offer or reply.
type Row = { expires: number; offer?: string; reply?: string };

// Each invitation is its own object, so its calls run one at a time and a
// read followed by a write cannot interleave with another caller.
export class Invitation extends DurableObject {
  // Nothing lives in memory. An alarm destroys the row at `expires`, and
  // because alarms can fire late, every call also checks the deadline itself.
  private async current(): Promise<Row | null> {
    const row = await this.ctx.storage.get<Row>("state");
    if (!row) return null;
    if (Date.now() < row.expires) return row;
    await this.destroy();
    return null;
  }

  private async destroy() {
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
  }

  async offer(offer: string) {
    if (await this.current()) return "taken";
    const expires = Date.now() + ttl;
    // The alarm goes first, so a row can never exist without one.
    await this.ctx.storage.setAlarm(expires);
    await this.ctx.storage.put<Row>("state", { expires, offer });
    return "stored";
  }

  async claim() {
    const row = await this.current();
    if (!row?.offer) return "gone";
    // The offer leaves with its reader. The row stays only to accept one reply.
    await this.ctx.storage.put<Row>("state", { expires: row.expires });
    return { data: row.offer };
  }

  async answer(reply: string) {
    const row = await this.current();
    if (!row) return "gone";
    if (row.offer) return "unread";
    if (row.reply) return "answered";
    await this.ctx.storage.put<Row>("state", { ...row, reply });
    return "stored";
  }

  async collect() {
    const row = await this.current();
    if (!row) return "gone";
    if (!row.reply) return "waiting";
    await this.destroy();
    return { data: row.reply };
  }

  async alarm() {
    await this.destroy();
  }
}
