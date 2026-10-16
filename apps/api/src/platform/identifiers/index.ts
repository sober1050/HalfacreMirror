import pg from 'pg';
import type { Clock } from '../clock/index.js';
import { systemClock } from '../clock/index.js';

export const ID_EPOCH = Date.parse('2026-01-01T00:00:00.000Z');
export const MAX_TIMESTAMP = (1n << 41n) - 1n;
const MAX_SEQUENCE = 4095;
export interface IdGenerator {
  next(): Promise<string>;
}
export function snowflake(timestamp: number, nodeId: number, sequence: number): string {
  const time = BigInt(timestamp - ID_EPOCH);
  if (
    time < 0n ||
    time > MAX_TIMESTAMP ||
    !Number.isInteger(nodeId) ||
    nodeId < 0 ||
    nodeId > 1023 ||
    !Number.isInteger(sequence) ||
    sequence < 0 ||
    sequence > MAX_SEQUENCE
  )
    throw new Error('ID_RANGE_INVALID');
  const result = (time << 22n) | (BigInt(nodeId) << 12n) | BigInt(sequence);
  if (result === 0n) throw new Error('ID_RANGE_INVALID');
  return result.toString();
}
export function slot(timestamp: number, sequence = 0): bigint {
  return (BigInt(timestamp - ID_EPOCH) << 12n) | BigInt(sequence);
}
export function slotTime(value: bigint): number {
  return ID_EPOCH + Number(value >> 12n);
}
export function slotId(value: bigint, nodeId: number): string {
  return snowflake(slotTime(value), nodeId, Number(value & 4095n));
}

/** Clock and committed-range callback make runtime failure semantics directly testable. */
export class Snowflake implements IdGenerator {
  private lastTime = -1;
  private sequence = 0;
  private reservedUntil = -1;
  private tail: Promise<unknown> = Promise.resolve();
  constructor(
    private readonly nodeId: number,
    private readonly reserve: (through: bigint) => Promise<void>,
    private readonly healthy: () => boolean,
    private readonly clock: Clock = systemClock,
  ) {}
  next(): Promise<string> {
    const result = this.tail.then(() => this.allocate());
    this.tail = result.catch(() => undefined);
    return result;
  }
  private async allocate(): Promise<string> {
    if (!this.healthy()) throw new Error('ID_NODE_UNAVAILABLE');
    let now = this.clock.now().getTime();
    if (now < this.lastTime) {
      if (this.lastTime - now > 5) throw new Error('ID_CLOCK_ROLLBACK');
      await this.clock.sleep(this.lastTime - now);
      now = this.clock.now().getTime();
      if (now < this.lastTime) throw new Error('ID_CLOCK_ROLLBACK');
    }
    let sequence = now === this.lastTime ? this.sequence + 1 : 0;
    if (sequence > MAX_SEQUENCE) {
      await this.clock.sleep(1);
      now = this.clock.now().getTime();
      if (now <= this.lastTime) throw new Error('ID_SEQUENCE_EXHAUSTED');
      sequence = 0;
    }
    // Validate the timestamp before persisting a reservation.
    const id = snowflake(now, this.nodeId, sequence);
    if (now > this.reservedUntil) {
      const through = now + 1000;
      snowflake(through, this.nodeId, MAX_SEQUENCE);
      await this.reserve(slot(through, MAX_SEQUENCE));
      this.reservedUntil = through;
    }
    if (!this.healthy()) throw new Error('ID_NODE_UNAVAILABLE');
    this.lastTime = now;
    this.sequence = sequence;
    return id;
  }
}

/** Timers may wake early. Wait for the watermark itself, without tolerating a backwards clock. */
export async function waitPastReservation(
  reservedThrough: bigint,
  clock: Clock = systemClock,
  monotonicNow: () => number = () => performance.now(),
): Promise<void> {
  const deadline = slotTime(reservedThrough) + 1;
  const started = monotonicNow();
  let observed = clock.now().getTime();
  if (deadline - observed > 2000) throw new Error('ID_RESTART_CLOCK_ROLLBACK');
  while (observed < deadline) {
    const remainingBudget = 2000 - (monotonicNow() - started);
    if (remainingBudget <= 0) throw new Error('ID_RESTART_CLOCK_ROLLBACK');
    await clock.sleep(Math.max(1, Math.ceil(Math.min(deadline - observed, remainingBudget))));
    const next = clock.now().getTime();
    if (next < observed) throw new Error('ID_RESTART_CLOCK_ROLLBACK');
    observed = next;
  }
}

export class DatabaseIdGenerator implements IdGenerator {
  private live = true;
  private constructor(
    private readonly client: pg.Client,
    private readonly generator: Snowflake,
  ) {
    client.on('error', () => {
      this.live = false;
    });
    client.on('end', () => {
      this.live = false;
    });
  }
  static async open(
    databaseUrl: string,
    nodeId: number,
    clock: Clock = systemClock,
  ): Promise<DatabaseIdGenerator> {
    if (!Number.isInteger(nodeId) || nodeId < 1 || nodeId > 1023)
      throw new Error('INVALID_NODE_ID');
    const client = new pg.Client({ connectionString: databaseUrl, options: '-c timezone=UTC' });
    // Install a listener before connecting; an idle socket failure must never crash the process.
    let healthy = true;
    client.on('error', () => {
      healthy = false;
    });
    client.on('end', () => {
      healthy = false;
    });
    try {
      await client.connect();
      const lock = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock(184372, $1) AS locked',
        [nodeId],
      );
      if (!lock.rows[0]?.locked) throw new Error('ID_NODE_OCCUPIED');
      await client.query('BEGIN');
      const bootstrap = await client.query<{ reserved_through: string }>(
        'SELECT reserved_through FROM identifier_nodes WHERE node_id = 0 FOR UPDATE',
      );
      if (!bootstrap.rows[0]) throw new Error('DATABASE_BASELINE_REQUIRED');
      const existing = await client.query<{ reserved_through: string | null }>(
        'SELECT reserved_through FROM identifier_nodes WHERE node_id = $1',
        [nodeId],
      );
      if (!existing.rows.length) {
        const last = BigInt(bootstrap.rows[0].reserved_through);
        let next = slot(clock.now().getTime());
        if (next <= last) next = last + 1n;
        if (slotTime(next) > clock.now().getTime() + 5) throw new Error('ID_CLOCK_ROLLBACK');
        await client.query(
          'INSERT INTO identifier_nodes(id, node_id, reserved_through) VALUES ($1, $2, NULL)',
          [slotId(next, 0), nodeId],
        );
        await client.query('UPDATE identifier_nodes SET reserved_through = $1 WHERE node_id = 0', [
          next.toString(),
        ]);
      }
      await client.query('COMMIT');
      const previous = existing.rows[0]?.reserved_through;
      if (previous !== null && previous !== undefined)
        await waitPastReservation(BigInt(previous), clock);

      let owner: DatabaseIdGenerator;
      const generator = new Snowflake(
        nodeId,
        async (through) => {
          try {
            await client.query(
              'UPDATE identifier_nodes SET reserved_through = $1 WHERE node_id = $2',
              [through.toString(), nodeId],
            );
          } catch (error) {
            healthy = false;
            owner.live = false;
            throw error;
          }
        },
        () => healthy && owner?.live !== false,
        clock,
      );
      owner = new DatabaseIdGenerator(client, generator);
      return owner;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      await client.end().catch(() => undefined);
      throw error;
    }
  }
  next() {
    return this.generator.next();
  }
  get ready() {
    return this.live;
  }
  async check(): Promise<void> {
    if (!this.live) throw new Error('ID_NODE_UNAVAILABLE');
    try {
      await this.client.query('SELECT 1');
    } catch (error) {
      this.live = false;
      throw error;
    }
  }
  async close() {
    this.live = false;
    await this.client.end();
  }
}
