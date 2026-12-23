import { attribute } from "../../app/src/board/display-name.ts";
import { presenceLimit, presenceTtl, type Beat, type Company, type Peer } from "../../app/src/board/presence.ts";

type Client = Omit<Peer, "mine"> & { identity: string; seen: number };

// Open editors of one room, in memory only. An evicted room forgets them and learns them again from the next beats.
export class Roster {
  private clients = new Map<string, Client>();

  /** The first color no other window has. */
  private color() {
    const used = new Set([...this.clients.values()].map(client => client.color));
    let color = 0;
    while (used.has(color)) color++;
    return color;
  }

  /** Records a beat and returns everyone else. `identity` is the verified digest, and it never leaves this class. */
  beat(identity: string, { client, leave, ...here }: Beat, now: number): Company {
    for (const [key, { seen }] of this.clients) if (now - seen > presenceTtl) this.clients.delete(key);
    // The account is part of the key, so another person can't move or remove a window by reusing its ID.
    const key = identity + ":" + client;
    if (leave) {
      this.clients.delete(key);
      return { peers: [] };
    }
    const known = this.clients.get(key);
    // A full room still answers, so saves keep arriving. The extra window just isn't listed.
    if (known || this.clients.size < presenceLimit) {
      this.clients.set(key, { ...here, id: known?.id ?? crypto.randomUUID(), color: known?.color ?? this.color(), identity, seen: now });
    }
    const self = this.clients.get(key);
    return {
      ...(self && { self: { color: self.color } }),
      peers: [...this.clients].filter(([other]) => other !== key)
        .map(([, { identity: owner, seen, ...peer }]) => ({ ...peer, ...attribute(peer.name, owner, identity) })),
    };
  }

  clear() {
    this.clients.clear();
  }
}
