import { indexBetween, indexesAbove } from './store.ts';

/*
 * An axis: the rows of a sheet, or its columns, and the order they stand in.
 *
 * A row keeps who it is while rows are put in above it, taken out or moved: that is what lets
 * a cell stay one record, and a formula keep pointing at its cells, whatever happens around
 * them. So a row is known by a key, and where it stands (its place, counted from zero) is
 * worked out here.
 *
 * - A natural row is one of the rows an untouched sheet has. Its key is its number on that
 *   sheet, counted from zero. There is no end to them: below the last row of a sheet stand
 *   the ones that come into view when a row above is taken out.
 * - A made row is one that was put in. Its key is text (`~kfjqhzmt`).
 *
 * Only a row that is not where the untouched sheet has it says so (`Placed`): one that was
 * put in or moved stands `after` so many natural rows (0 is the top), in the order of `index`
 * among the rows that stand after the same one; one that was taken out is `gone`, and keeps
 * its place, so what pointed at it knows where it was. On an untouched sheet nothing says
 * anything, a key is its place, and nothing here costs more than that.
 *
 * Everything is found by searching the rows that say something, never by walking the sheet:
 * a place costs the logarithm of how many rows were put in, moved or taken out.
 */

/** A row or a column: a number for a natural one (counted from zero), text for a made one. */
export type Key = number | string;

/** Where a row or column stands when it is not where the untouched sheet has it. */
export type Placed = {
	/** How many natural rows stand before it; with `index`, for one that was put in or moved. */
	after?: number;
	/** Its order among the ones that stand after the same natural row (a fractional index). */
	index?: string;
	/** True for one that was taken out. */
	gone?: true;
};

/** A change to an axis, to be written as a record: the key and what it says now. */
export type Placing = { key: Key; placed: Placed };

/** How many letters a made key has after its `~`. */
const MADE_LETTERS = 8;

type Entry = {
	key: Key;
	/** True when `after` and `index` say where it stands; false for a natural one that is only gone. */
	set: boolean;
	after: number;
	index: string;
	gone: boolean;
};

/** Natural keys by their number, made ones by their text, a natural one first. */
function byKey(a: Key, b: Key): number {
	if (typeof a === 'number') return typeof b === 'number' ? a - b : -1;
	if (typeof b === 'number') return 1;
	return a < b ? -1 : a > b ? 1 : 0;
}

/** The order of two entries that say where they stand. */
function byPlace(a: Entry, b: Entry): number {
	if (a.after !== b.after) return a.after - b.after;
	if (a.index !== b.index) return a.index < b.index ? -1 : 1;
	return byKey(a.key, b.key);
}

/** The first place in a sorted list that `test` holds for (it holds for every one after). */
function first<T>(list: readonly T[], test: (item: T) => boolean): number {
	let low = 0;
	let high = list.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (test(list[middle])) high = middle;
		else low = middle + 1;
	}
	return low;
}

/**
 * `count` indexes in rising order, all above `below` and under `above` (either may be open),
 * made by halving so they stay short however many are asked for.
 */
function indexesBetween(below: string | undefined, above: string | undefined, count: number) {
	if (count <= 0) return [];
	if (above === undefined) return indexesAbove(below, count);
	const made: string[] = new Array(count);
	const fill = (from: number, to: number, low: string | undefined, high: string) => {
		if (from >= to) return;
		const middle = (from + to) >> 1;
		const index = indexBetween(low, high);
		made[middle] = index;
		fill(from, middle, low, index);
		fill(middle + 1, to, index, high);
	};
	fill(0, count, below, above);
	return made;
}

export class Axis {
	/** Every key that says something, by key. */
	#entries = new Map<Key, Entry>();
	/** The natural keys that do not stand at their natural place (moved or gone), rising. */
	#out: number[] = [];
	/** Every entry that says where it stands, gone ones too, in order. */
	#set: Entry[] = [];
	/** The ones of `#set` that are there, in order: these have a place. */
	#live: Entry[] = [];
	/** Goes up whenever a place may have changed. */
	#stamp = 0;

	/** Goes up whenever a place may have changed: what was worked out from places is good as long as this stands. */
	get stamp(): number {
		return this.#stamp;
	}

	/** True while no row says anything: nothing was ever put in, moved or taken out. */
	get untouched(): boolean {
		return this.#entries.size === 0;
	}

	/** True while every row stands where the untouched sheet has it: a key is then its place. */
	get plain(): boolean {
		return this.#out.length === 0 && this.#live.length === 0;
	}

	/** Takes in what a key says now; `undefined` when it says nothing any more. */
	set(key: Key, placed: Placed | undefined) {
		const before = this.#entries.get(key);
		if (before) {
			this.#entries.delete(key);
			if (typeof key === 'number') {
				const at = first(this.#out, (n) => n >= key);
				if (this.#out[at] === key) this.#out.splice(at, 1);
			}
			if (before.set) {
				const at = first(this.#set, (entry) => byPlace(entry, before) >= 0);
				if (this.#set[at] === before) this.#set.splice(at, 1);
				if (!before.gone) {
					const live = first(this.#live, (entry) => byPlace(entry, before) >= 0);
					if (this.#live[live] === before) this.#live.splice(live, 1);
				}
			}
		}
		const set = placed?.after !== undefined && placed.index !== undefined;
		const gone = placed?.gone === true;
		// A natural key that says neither is where it always was; a made one is nowhere.
		if (set || (gone && typeof key === 'number')) {
			const entry: Entry = {
				key,
				set,
				after: set ? placed!.after! : 0,
				index: set ? placed!.index! : '',
				gone
			};
			this.#entries.set(key, entry);
			if (typeof key === 'number') {
				this.#out.splice(
					first(this.#out, (n) => n >= key),
					0,
					key
				);
			}
			if (set) {
				this.#set.splice(
					first(this.#set, (other) => byPlace(other, entry) >= 0),
					0,
					entry
				);
				if (!gone) {
					this.#live.splice(
						first(this.#live, (other) => byPlace(other, entry) >= 0),
						0,
						entry
					);
				}
			}
		}
		if (before || this.#entries.has(key)) this.#stamp++;
	}

	/** How many natural keys below `n` stand at their natural place. */
	#naturalsBelow(n: number): number {
		return n - first(this.#out, (key) => key >= n);
	}

	/** How many of the ones with a place stand after at most `after` natural rows. */
	#liveUpTo(after: number): number {
		return first(this.#live, (entry) => entry.after > after);
	}

	/** Where natural key `n` stands, or would stand: the place of whatever comes first from there on. */
	#start(n: number): number {
		return this.#naturalsBelow(n) + this.#liveUpTo(n);
	}

	/** The key at a place. Every place has one: below the last row stand natural rows without end. */
	at(place: number): Key {
		if (this.plain) return place;
		const top = this.#liveUpTo(0);
		if (place < top) return this.#live[place].key;
		// The last natural key whose start is not past the place: the place is that key's, or
		// one of those that stand after it.
		let low = 0;
		let high = place + this.#out.length;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (this.#start(middle) <= place) low = middle;
			else high = middle - 1;
		}
		const behind = place - this.#start(low);
		const there = !this.#entries.has(low);
		if (there && behind === 0) return low;
		return this.#live[this.#liveUpTo(low) + behind - (there ? 1 : 0)].key;
	}

	/**
	 * Where a key stands. For one that is gone: the place of what stands where it stood (the
	 * next one), with `gone`. Undefined for a made key that says nothing: it is no row at all.
	 */
	where(key: Key): { place: number; gone: boolean } | undefined {
		const entry = this.#entries.get(key);
		if (!entry)
			return typeof key === 'number' ? { place: this.#start(key), gone: false } : undefined;
		if (!entry.set) return { place: this.#start(entry.key as number), gone: true };
		const before = this.#naturalsBelow(entry.after);
		const among = first(this.#live, (other) => byPlace(other, entry) >= 0);
		return { place: before + among, gone: entry.gone };
	}

	/** The place of a key that is there; undefined for one that is gone or is no row. */
	find(key: Key): number | undefined {
		if (typeof key === 'number' && this.plain) return key;
		const found = this.where(key);
		return found && !found.gone ? found.place : undefined;
	}

	/** True for a key that is there. */
	has(key: Key): boolean {
		const entry = this.#entries.get(key);
		return entry ? !entry.gone : typeof key === 'number';
	}

	/**
	 * The order of two keys along the axis, gone ones where they stood. A made key that says
	 * nothing comes last. It holds while neither key is moved: putting other rows in or taking
	 * them out never changes it.
	 */
	compare(a: Key, b: Key): number {
		if (typeof a === 'number' && typeof b === 'number' && this.#set.length === 0) return a - b;
		const ea = this.#slot(a);
		const eb = this.#slot(b);
		if (!ea || !eb) return ea ? -1 : eb ? 1 : byKey(a, b);
		// A natural key at its natural place stands before those that stand after it.
		if (ea.after !== eb.after) return ea.after - eb.after;
		if (ea.natural !== eb.natural) return ea.natural ? -1 : 1;
		if (ea.natural) return 0;
		if (ea.index !== eb.index) return ea.index < eb.index ? -1 : 1;
		return byKey(a, b);
	}

	/** Where a key stands in the order: after how many natural rows, as itself or by an index. */
	#slot(key: Key): { after: number; natural: boolean; index: string } | undefined {
		const entry = this.#entries.get(key);
		if (entry?.set) return { after: entry.after, natural: false, index: entry.index };
		if (typeof key !== 'number') return undefined;
		// Natural key n is the last of the first n + 1 natural rows, and the first of all that
		// stands after that many.
		return { after: key + 1, natural: true, index: '' };
	}

	/**
	 * The places for `count` keys that are to stand right behind `left` (at the top when there
	 * is none), in front of whatever stands there now. `leaving` are keys that are about to
	 * stand elsewhere (the ones being moved): they are no neighbours.
	 *
	 * Two people who put a row in at the same spot at the same moment make the same index, and
	 * the two rows are told apart by their keys alone. Nothing fits between such a pair, so the
	 * ones that share `left`'s index and stand behind it are given new indexes along with the
	 * new keys (`moved`).
	 */
	#behind(
		left: Key | undefined,
		count: number,
		leaving: ReadonlySet<Key>
	): { after: number; indexes: string[]; moved: Placing[] } {
		const entry = left === undefined ? undefined : this.#entries.get(left);
		const after = left === undefined ? 0 : entry?.set ? entry.after : (left as number) + 1;
		const below = entry?.set ? entry.index : undefined;
		let at = entry?.set
			? first(this.#set, (other) => byPlace(other, entry) > 0)
			: first(this.#set, (other) => other.after >= after);
		const next = (): Entry | undefined => {
			while (at < this.#set.length && leaving.has(this.#set[at].key)) at++;
			const found = this.#set[at];
			return found && found.after === after ? found : undefined;
		};
		const tied: Entry[] = [];
		let above = next();
		while (above && above.index === below) {
			tied.push(above);
			at++;
			above = next();
		}
		const indexes = indexesBetween(below, above?.index, count + tied.length);
		return {
			after,
			indexes: indexes.slice(0, count),
			moved: tied.map((other, i) => ({
				key: other.key,
				placed: {
					after,
					index: indexes[count + i],
					...(other.gone ? { gone: true as const } : {})
				}
			}))
		};
	}

	/** A key no row has yet. */
	#fresh(taken: Set<Key>): string {
		for (;;) {
			let key = '~';
			for (let i = 0; i < MADE_LETTERS; i++) {
				key += String.fromCharCode(97 + Math.floor(Math.random() * 26));
			}
			if (!this.#entries.has(key) && !taken.has(key)) {
				taken.add(key);
				return key;
			}
		}
	}

	/**
	 * What to write to put `count` new rows in at `place`: the row that stands there now, and
	 * every one below, moves down. The first `count` of what comes back are the new rows, top
	 * to bottom.
	 */
	insert(place: number, count: number): Placing[] {
		const left = place > 0 ? this.at(place - 1) : undefined;
		const { after, indexes, moved } = this.#behind(left, count, new Set());
		const taken = new Set<Key>();
		return [
			...indexes.map((index) => ({ key: this.#fresh(taken), placed: { after, index } })),
			...moved
		];
	}

	/** What to write to take out the `count` rows from `place` on. */
	remove(place: number, count: number): Placing[] {
		const out: Placing[] = [];
		for (let i = 0; i < count; i++) {
			const key = this.at(place + i);
			const entry = this.#entries.get(key);
			out.push({
				key,
				placed: entry?.set ? { after: entry.after, index: entry.index, gone: true } : { gone: true }
			});
		}
		return out;
	}

	/**
	 * What to write to move the `count` rows from `from` on so that they stand in front of
	 * the row that is at `to` now. Nothing when that is where they stand already.
	 */
	move(from: number, count: number, to: number): Placing[] {
		if (count <= 0 || (to >= from && to <= from + count)) return [];
		const keys: Key[] = [];
		for (let i = 0; i < count; i++) keys.push(this.at(from + i));
		const left = to > 0 ? this.at(to - 1) : undefined;
		const { after, indexes, moved } = this.#behind(left, count, new Set(keys));
		return [...keys.map((key, i) => ({ key, placed: { after, index: indexes[i] } })), ...moved];
	}
}
