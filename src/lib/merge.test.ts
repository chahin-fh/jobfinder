import { describe, expect, it } from 'vitest';
import { mergeMessages } from './merge';

const msg = (id: string, text: string, seconds: number) => ({
	id,
	text,
	timestamp: new Date(seconds * 1000)
});

describe('mergeMessages', () => {
	it('adds new server rows in time order', () => {
		const out = mergeMessages([msg('a', 'hi', 1)], [msg('a', 'hi', 1), msg('b', 'yo', 2)]);
		expect(out.map((m) => m.id)).toEqual(['a', 'b']);
	});

	it('keeps failed and still-pending bubbles', () => {
		const out = mergeMessages([msg('failed-1', 'x', 3), msg('pending-2', 'y', 4)], []);
		expect(out.map((m) => m.id)).toEqual(['failed-1', 'pending-2']);
	});

	it('drops a pending bubble once the server has it', () => {
		const out = mergeMessages([msg('pending-1', 'hi', 10)], [msg('a', 'hi', 11)]);
		expect(out.map((m) => m.id)).toEqual(['a']);
	});

	it('keeps a repeat of an older text while it is in flight', () => {
		const out = mergeMessages([msg('pending-1', 'ok', 100)], [msg('a', 'ok', 1)]);
		expect(out).toHaveLength(2);
	});
});
