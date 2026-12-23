import { attribute } from "../../app/src/board/display-name.ts";
import { presenceLimit, presenceTtl, type Beat, type ClientKind, type Company, type Here, type Peer } from "../../app/src/board/presence.ts";

// Only the Worker lists an agent. A beat can't name this kind, because readBeat() accepts windows alone.
type RoomPeer = Omit<Peer, "kind"> & { kind: ClientKind | "agent" };
type RoomCompany = Omit<Company, "peers"> & { peers: RoomPeer[] };
type Client = Omit<RoomPeer, "mine"> & { identity: string; seen: number };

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

  private prune(now: number) {
    for (const [key, { seen }] of this.clients) if (now - seen > presenceTtl) this.clients.delete(key);
  }

  private seat(key: string, identity: string, here: Here & Pick<RoomPeer, "kind" | "name">, now: number) {
    const known = this.clients.get(key);
    // A full room still answers, so saves keep arriving. The extra window just isn't listed.
    if (known || this.clients.size < presenceLimit) {
      this.clients.set(key, { ...here, id: known?.id ?? crypto.randomUUID(), color: known?.color ?? this.color(), identity, seen: now });
    }
  }

  /** Lists an MCP session after a board tool succeeded. Its key is apart from windows, so no beat can move or remove it. */
  attend(identity: string, agent: string, editing: boolean, now: number) {
    this.prune(now);
    this.seat(identity + ":agent:" + agent, identity, { kind: "agent", name: "MCP", visible: true, editing, cursor: null, trail: [] }, now);
  }

  /** Removes this account's agents, for when it turns MCP access off. */
  dismissAgents(identity: string) {
    for (const [key, client] of this.clients) if (client.kind === "agent" && client.identity === identity) this.clients.delete(key);
  }

  /** Records a beat and returns everyone else. `identity` is the verified digest, and it never leaves this class. */
  beat(identity: string, { client, leave, ...here }: Beat, now: number): RoomCompany {
    this.prune(now);
    // The account is part of the key, so another person can't move or remove a window by reusing its ID.
    const key = identity + ":" + client;
    if (leave) {
      this.clients.delete(key);
      return { peers: [] };
    }
    this.seat(key, identity, here, now);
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
