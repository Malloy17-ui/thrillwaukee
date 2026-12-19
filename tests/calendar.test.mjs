import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {schedule,chicagoClock,weekFor,upcoming,formatTime,createIcs} = require('../admin-calendar.js');

test('weekly cadence has exactly one three-hour filming session and two posts every other day',()=>{
  assert.equal(schedule.length,7);
  assert.deepEqual(schedule.map(day=>day.slots.length),[2,2,2,2,2,2,1]);
  assert.equal(schedule[6].slots[0].end-schedule[6].slots[0].start,180);
  assert.equal(formatTime(schedule[0].slots[0].start),'9:00 AM');
  assert.equal(formatTime(schedule[4].slots[1].start),'9:00 PM');
});

test('dates are determined in Central time rather than UTC or the browser timezone',()=>{
  const sunday=new Date('2026-12-21T03:00:00Z');
  const week=weekFor(sunday);
  assert.equal(week.dayIndex,6);
  assert.equal(new Date(week.monday).toISOString().slice(0,10),'2026-12-14');
  assert.equal(chicagoClock(sunday).minutes,21*60);
  assert.equal(upcoming(sunday)[0].day,'Monday');
  assert.equal(chicagoClock(new Date('2027-07-04T18:00:00Z')).minutes,13*60);
});

test('calendar export has one unique recurring event per slot with Central timezone and alarms',()=>{
  const text=createIcs(new Date('2026-12-21T03:00:00Z'));
  assert.equal((text.match(/BEGIN:VEVENT/g)||[]).length,13);
  assert.equal((text.match(/RRULE:FREQ=WEEKLY/g)||[]).length,13);
  assert.equal((text.match(/TRIGGER:-PT10M/g)||[]).length,13);
  assert.equal(new Set(text.match(/^UID:.*$/gm)).size,13);
  assert.match(text,/DTSTART;TZID=America\/Chicago:20261221T090000/);
  assert.match(text,/DTSTART;TZID=America\/Chicago:20261227T130000/);
  assert.match(text,/DTEND;TZID=America\/Chicago:20261227T160000/);
  assert.ok(text.endsWith('END:VCALENDAR\r\n'));
});
