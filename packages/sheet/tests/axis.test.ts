import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Axis, type Key, type Placed, type Placing } from '../src/lib/core/axis.ts';

/*
 * The axis against the plainest thing that could be right: a list of keys, spliced. Whatever
 * is put in, taken out or moved, a key's place on the axis is its place in the list.
 */

/** A random number generator that gives the same numbers every run (mulberry32). */
function random(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const NATURALS = 400;
const LOOKED_AT = 160;

function write(axis: Axis, said: Map<Key, Placed>, placings: Placing[]) {
	for (const { key, placed } of placings) {
		said.set(key, placed);
		axis.set(key, placed);
	}
}

function same(axis: Axis, list: Key[], gone: Key[], note: string) {
	for (let place = 0; place < LOOKED_AT; place++) {
		assert.equal(axis.at(place), list[place], `${note}: the key at place ${place}`);
		assert.deepEqual(
			axis.where(list[place]),
			{ place, gone: false },
			`${note}: where ${String(list[place])} is`
		);
		assert.equal(axis.find(list[place]), place);
		assert.equal(axis.has(list[place]), true);
	}
	for (const key of gone) {
		assert.equal(axis.where(key)?.gone, true, `${note}: ${String(key)} is gone`);
		assert.equal(axis.find(key), undefined);
		assert.equal(axis.has(key), false);
	}
	for (let place = 1; place < LOOKED_AT; place++) {
		assert.ok(axis.compare(list[place - 1], list[place]) < 0, `${note}: order at ${place}`);
		assert.ok(axis.compare(list[place], list[place - 1]) > 0);
	}
}

test('an untouched axis: a key is its place', () => {
	const axis = new Axis();
	assert.equal(axis.plain, true);
	assert.equal(axis.at(0), 0);
	assert.equal(axis.at(99_999), 99_999);
	assert.equal(axis.find(7), 7);
	assert.deepEqual(axis.where(7), { place: 7, gone: false });
	assert.equal(axis.where('~nobody'), undefined);
	assert.equal(axis.has('~nobody'), false);
	assert.equal(axis.compare(3, 9) < 0, true);
});

test('rows put in, taken out and moved stand where a spliced list has them', () => {
	for (let seed = 1; seed <= 40; seed++) {
		const next = random(seed);
		const pick = (n: number) => Math.floor(next() * n);
		const axis = new Axis();
		const said = new Map<Key, Placed>();
		const list: Key[] = Array.from({ length: NATURALS }, (_, i) => i);
		const gone: Key[] = [];
		for (let step = 0; step < 60; step++) {
			const what = pick(3);
			const place = pick(60);
			const count = 1 + pick(3);
			if (what === 0) {
				const placings = axis.insert(place, count);
				write(axis, said, placings);
				list.splice(place, 0, ...placings.slice(0, count).map((p) => p.key));
			} else if (what === 1) {
				const placings = axis.remove(place, count);
				assert.deepEqual(
					placings.map((p) => p.key),
					list.slice(place, place + count)
				);
				write(axis, said, placings);
				gone.push(...list.splice(place, count));
			} else {
				const to = pick(64);
				const placings = axis.move(place, count, to);
				write(axis, said, placings);
				if (!(to >= place && to <= place + count)) {
					const keys = list.splice(place, count);
					list.splice(to > place ? to - count : to, 0, ...keys);
				} else assert.equal(placings.length, 0);
			}
			same(axis, list, gone, `seed ${seed}, step ${step}`);
		}
		// The same records in any order make the same axis: what a peer gets, however it arrives.
		const again = new Axis();
		const entries = [...said.entries()];
		for (let i = entries.length - 1; i > 0; i--) {
			const j = pick(i + 1);
			[entries[i], entries[j]] = [entries[j], entries[i]];
		}
		for (const [key, placed] of entries) again.set(key, placed);
		same(again, list, gone, `seed ${seed}, built again`);
		// And taken back one by one, the axis is untouched again.
		for (const [key] of entries) again.set(key, undefined);
		assert.equal(again.plain, true);
		assert.equal(again.at(123), 123);
	}
});

test('a row that is gone keeps its place: what pointed at it knows where it was', () => {
	const axis = new Axis();
	const said = new Map<Key, Placed>();
	write(axis, said, axis.remove(4, 2));
	assert.deepEqual(axis.where(4), { place: 4, gone: true });
	assert.deepEqual(axis.where(5), { place: 4, gone: true });
	assert.deepEqual(axis.where(6), { place: 4, gone: false });
	const [made] = axis.insert(2, 1);
	write(axis, said, [made]);
	assert.deepEqual(axis.where(4), { place: 5, gone: true });
	write(axis, said, axis.remove(2, 1));
	assert.deepEqual(axis.where(made.key), { place: 2, gone: true });
	assert.equal(axis.at(2), 2);
	// Taken back: it is there again, at the same place.
	axis.set(made.key, { after: made.placed.after, index: made.placed.index });
	assert.deepEqual(axis.where(made.key), { place: 2, gone: false });
});

test('two rows put in at one spot at one moment, and a third between them', () => {
	const mine = new Axis();
	const theirs = new Axis();
	const [a] = mine.insert(3, 1);
	const [b] = theirs.insert(3, 1);
	assert.equal(a.placed.index, b.placed.index);
	for (const axis of [mine, theirs]) {
		axis.set(a.key, a.placed);
		axis.set(b.key, b.placed);
	}
	// Both have the two rows in the same order.
	assert.deepEqual([mine.at(3), mine.at(4)], [theirs.at(3), theirs.at(4)]);
	const upper = mine.at(3);
	const lower = mine.at(4);
	const placings = mine.insert(4, 1);
	for (const axis of [mine, theirs]) for (const p of placings) axis.set(p.key, p.placed);
	for (const axis of [mine, theirs]) {
		assert.deepEqual([axis.at(3), axis.at(4), axis.at(5)], [upper, placings[0].key, lower]);
		assert.equal(axis.at(6), 3);
	}
});

test('many rows put in at once have short indexes', () => {
	const axis = new Axis();
	const said = new Map<Key, Placed>();
	write(axis, said, axis.insert(5, 1));
	write(axis, said, axis.insert(5, 1));
	const placings = axis.insert(6, 5000);
	write(axis, said, placings);
	assert.ok(Math.max(...placings.map((p) => p.placed.index!.length)) < 24);
	assert.equal(axis.at(5 + 5000 + 2), 5);
	assert.equal(axis.at(4), 4);
});
