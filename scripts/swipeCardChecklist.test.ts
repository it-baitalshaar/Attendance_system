import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EMPTY_SWIPE_TOUCHES,
  swipeChecklist,
  type SwipeChecklistContext,
  type SwipeTouchState,
} from '../src/app/lib/swipeCardChecklist';

function ctx(partial: Partial<SwipeChecklistContext>): SwipeChecklistContext {
  return {
    showEntryMode: true,
    department: 'Construction',
    statusAttendance: 'present',
    attendanceType: 'Present',
    overtimeEnabled: true,
    overtimeTypeShown: true,
    ...partial,
  };
}

function touched(partial: Partial<SwipeTouchState>): SwipeTouchState {
  return { ...EMPTY_SWIPE_TOUCHES, ...partial };
}

function missingIds(partialCtx: Partial<SwipeChecklistContext>, partialTouch: Partial<SwipeTouchState>) {
  return swipeChecklist(ctx(partialCtx), touched(partialTouch)).missing.map((row) => row.id);
}

test('a working day stays put until Confirm, and a default Present is not a touch', () => {
  const result = swipeChecklist(ctx({}), EMPTY_SWIPE_TOUCHES);
  assert.equal(result.autoAdvance, false);
  assert.equal(result.nonWorking, false);
  assert.deepEqual(missingIds({}, {}), ['status']);
});

test('Construction Present: project tap covers regular hours; overtime, type, and note stay explicit', () => {
  assert.deepEqual(
    missingIds({}, { status: true }),
    ['project', 'note']
  );
  assert.deepEqual(
    missingIds({}, { status: true, project: true }),
    ['overtime', 'overtimeType', 'note']
  );
  const ready = swipeChecklist(
    ctx({}),
    touched({ status: true, project: true, overtime: true, overtimeType: true, note: true })
  );
  assert.equal(ready.missing.length, 0);
  assert.equal(ready.autoAdvance, false);
});

test('Maintenance Present asks for regular hours; Weekend hours come with the project', () => {
  assert.ok(
    missingIds(
      { department: 'Maintenance', attendanceType: 'Present' },
      { status: true, project: true }
    ).includes('hours')
  );
  assert.equal(
    missingIds(
      { department: 'Maintenance', attendanceType: 'Weekend' },
      { status: true, project: true }
    ).includes('hours'),
    false
  );
  assert.ok(
    missingIds(
      { department: 'Maintenance', attendanceType: 'Half Day AM' },
      { status: true, project: true }
    ).includes('hours')
  );
});

test('overtime is skipped when the employee cannot earn it, and the type is skipped when the chips are hidden', () => {
  assert.equal(
    missingIds({ overtimeEnabled: false }, { status: true, project: true, note: true }).includes('overtime'),
    false
  );
  const hiddenType = swipeChecklist(
    ctx({ overtimeTypeShown: false }),
    touched({ status: true, project: true, overtime: true, note: true })
  );
  assert.equal(hiddenType.missing.length, 0);
  assert.equal(hiddenType.autoAdvance, false);
});

test('Saqiya Present is status plus a note, then Confirm — no project or overtime', () => {
  const result = swipeChecklist(
    ctx({ showEntryMode: false, department: 'Saqiya', attendanceType: 'Present' }),
    touched({ status: true })
  );
  assert.deepEqual(result.missing.map((row) => row.id), ['note']);
  assert.equal(result.autoAdvance, false);
  assert.equal(result.requirements.some((row) => row.id === 'project'), false);
});

test('Absent and Sick Leave auto-advance after a reason and a note, with no hours', () => {
  const absent = swipeChecklist(
    ctx({ statusAttendance: 'absent', attendanceType: 'Absent' }),
    touched({ status: true })
  );
  assert.equal(absent.nonWorking, true);
  assert.equal(absent.autoAdvance, true);
  assert.deepEqual(absent.missing.map((row) => row.id), ['reason', 'note']);
  assert.equal(absent.requirements.some((row) => row.id === 'project'), false);

  const sick = swipeChecklist(
    ctx({ statusAttendance: 'absent', attendanceType: 'Sick Leave' }),
    touched({ status: true, reason: true, note: true })
  );
  assert.equal(sick.missing.length, 0);
  assert.equal(sick.autoAdvance, true);

  const excuse = swipeChecklist(
    ctx({ statusAttendance: 'absent', attendanceType: 'Absence without excuse' }),
    touched({ status: true, reason: true })
  );
  assert.deepEqual(excuse.missing.map((row) => row.id), ['note']);
});

test('Vacation has no absence reason; the note alone moves the card on', () => {
  const vacation = swipeChecklist(
    ctx({ statusAttendance: 'vacation', attendanceType: 'Vacation' }),
    touched({ status: true })
  );
  assert.equal(vacation.autoAdvance, true);
  assert.deepEqual(vacation.missing.map((row) => row.id), ['note']);
  assert.equal(vacation.requirements.some((row) => row.id === 'reason'), false);

  const done = swipeChecklist(
    ctx({ statusAttendance: 'vacation', attendanceType: 'Vacation' }),
    touched({ status: true, note: true })
  );
  assert.equal(done.missing.length, 0);
});
