/**
 * KF-S2-QA-001, KF-S2-QA-002 — who may read what about a child. NEEDS POSTGRESQL AND
 * REDIS.
 *
 *   · every read of Sprint 2 as every role, searched for values that the role must not
 *     get (RBAC §4), whatever the field that carries them is called
 *   · every request that names a record, from a parent of another child, a teacher of
 *     another classroom and the staff of another branch
 *
 * Other tenants are covered by the isolation suite, endpoint by endpoint and role by role.
 *
 * Run: pnpm --filter @kf/api test:auth
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { OPERATIONS } from '@kf/contracts';

import { ENDPOINT_PROBES, named, NOT_SERVED } from './isolation/coverage.mjs';
import { authHarness } from './support/auth-harness.mjs';
import { keysOf, nurseryKit, ok } from './support/nursery.mjs';

const kf = authHarness();
const { nursery } = nurseryKit(kf);

/** Planted once each, so that finding one says which field leaked. */
const SECRET = {
  guardianId: '28801011111111',
  pickupId: '29902022222222',
  alertNotes: 'NOTES-OF-THE-ALERT',
  conditionSummary: 'SUMMARY-WITHOUT-ALERT',
  conditionNotes: 'NOTES-WITHOUT-ALERT',
  overrideReason: 'REASON-OF-THE-OWNER',
  documentTitle: 'TITLE-OF-THE-DOCUMENT',
  publishedText: 'TEXT-THAT-IS-PUBLISHED',
  draftText: 'TEXT-NOBODY-APPROVED',
  unpublishedNote: 'NOTE-OF-AN-OPEN-DAY',
  reviewNote: 'NOTE-OF-THE-REVIEWER',
  medication: 'NAME-OF-THE-MEDICATION',
  incident: 'TEXT-OF-AN-APPROVED-INCIDENT',
  filedIncident: 'TEXT-OF-A-FILED-INCIDENT',
  closeNote: 'NOTE-OF-A-CLOSED-INCIDENT',
  message: 'TEXT-OF-A-MESSAGE',
};
const MANAGERS = ['OWNER', 'BRANCH_MANAGER'];
const FAMILY = ['PARENT'];
const REPORT_STAFF = [...MANAGERS, 'TEACHER', 'RECEPTIONIST'];

/** Who may find each value, and in which operation. Anywhere else it is a leak. */
const ALLOWED = {
  // FL-06: nobody gets a guardian's in full, and a manager gets a pickup person's on request.
  guardianId: {},
  pickupId: { childPickupList: MANAGERS },
  // FL-05: the full record is for managers and the family.
  alertNotes: { childMedicalRecordList: [...MANAGERS, ...FAMILY] },
  conditionSummary: { childMedicalRecordList: [...MANAGERS, ...FAMILY] },
  conditionNotes: { childMedicalRecordList: [...MANAGERS, ...FAMILY] },
  overrideReason: {
    childGet: [...MANAGERS, 'RECEPTIONIST'],
    childList: [...MANAGERS, 'RECEPTIONIST'],
  },
  documentTitle: { childDocumentList: [...MANAGERS, 'RECEPTIONIST', ...FAMILY] },
  // BR-13, FL-10: the family gets what a person approved, and nothing about how it came to be.
  publishedText: {
    childDailyReportList: [...REPORT_STAFF, ...FAMILY],
    childDailyReportGet: [...REPORT_STAFF, ...FAMILY],
    childFeedList: [...REPORT_STAFF, ...FAMILY],
  },
  draftText: { dailyReportGet: REPORT_STAFF },
  unpublishedNote: { dailyReportGet: REPORT_STAFF, classroomActivityList: REPORT_STAFF },
  reviewNote: { dailyReportGet: REPORT_STAFF, dailyReportList: REPORT_STAFF },
  medication: {
    medicationAuthorizationList: [...REPORT_STAFF, ...FAMILY],
    childMedicationAuthorizationList: [...REPORT_STAFF, ...FAMILY],
    childMedicationAdministrationList: [...MANAGERS, 'TEACHER', ...FAMILY],
    childFeedList: [...REPORT_STAFF, ...FAMILY],
  },
  // BR-14: the family gets what was approved, and nothing of the review.
  incident: {
    incidentList: [...REPORT_STAFF, ...FAMILY],
    incidentGet: [...REPORT_STAFF, ...FAMILY],
  },
  filedIncident: { incidentList: REPORT_STAFF },
  closeNote: { incidentList: REPORT_STAFF, incidentGet: REPORT_STAFF },
  // FL-09: those two and nobody else.
  message: { conversationMessageList: ['TEACHER', ...FAMILY] },
};

/** The reads about a child, with everything asked for that can be asked for. */
const READS = {
  childList: () => '/children',
  childGet: ({ child }) => `/children/${child}`,
  childGuardianList: ({ child }) => `/children/${child}/guardians`,
  guardianList: () => '/guardians',
  guardianBalanceGet: ({ guardian }) => `/guardians/${guardian}/balance`,
  guardianGet: ({ guardian }) => `/guardians/${guardian}`,
  childPickupList: ({ child }) => `/children/${child}/authorized-pickups?include=national_id`,
  pickupList: () => '/authorized-pickups',
  childMedicalRecordList: ({ child }) => `/children/${child}/medical-records`,
  childConsentsGet: ({ child }) => `/children/${child}/consents`,
  childDocumentList: ({ child }) => `/children/${child}/documents`,
  childAttendanceDayList: ({ child }) => `/children/${child}/attendance-days`,
  childFeeAssignmentList: ({ child }) => `/children/${child}/fee-assignments`,
  childDailyReportList: ({ child }) => `/children/${child}/daily-reports`,
  childDailyReportGet: ({ child }) => `/children/${child}/daily-reports/2026-09-01`,
  childFeedList: ({ child }) => `/children/${child}/feed`,
  dailyReportList: () => '/daily-reports?filter[date]=2026-09-02',
  dailyReportGet: ({ report }) => `/daily-reports/${report}`,
  classroomActivityList: ({ room }) =>
    `/classrooms/${room}/activity-entries?filter[date]=2026-09-02`,
  medicationAuthorizationList: () => '/medication-authorizations',
  childMedicationAuthorizationList: ({ child }) => `/children/${child}/medication-authorizations`,
  childMedicationAdministrationList: ({ child }) => `/children/${child}/medication-administrations`,
  classroomCareDueGet: ({ room }) => `/classrooms/${room}/care-due`,
  incidentList: () => '/incidents',
  incidentGet: ({ incident }) => `/incidents/${incident}`,
  childMessageContactList: ({ child }) => `/children/${child}/message-contacts`,
  conversationList: () => '/conversations',
  conversationGet: ({ conversation }) => `/conversations/${conversation}`,
  conversationMessageList: ({ conversation }) => `/conversations/${conversation}/messages`,
  mediaGet: ({ document }) => `/media/${document}`,
  classroomRosterGet: ({ room }) => `/classrooms/${room}/roster`,
};

let place;
let people;
let records;

before(async () => {
  await kf.start();
  place = await nursery({ seats: 1 });
  const { id, branch, room, as, admit, form, manager, guardiansOf, parentOf } = place;
  await admit();
  const owner = await as('OWNER');
  // The classroom is full, so only the owner can place this child, and says why.
  const child = ok(
    await owner.post(
      '/children',
      form({
        guardians: [
          {
            profile: {
              full_name: 'Huda Samir',
              phone: '+201112223344',
              national_id: SECRET.guardianId,
            },
            relationship: 'MOTHER',
            is_primary: true,
          },
        ],
        medical_records: [
          { category: 'ALLERGY', summary: 'Peanuts', notes: SECRET.alertNotes, is_alert: true },
          {
            category: 'CONDITION',
            summary: SECRET.conditionSummary,
            notes: SECRET.conditionNotes,
            is_alert: false,
          },
        ],
        placement_override: { reason: SECRET.overrideReason },
      }),
    ),
    201,
  );
  ok(
    await manager.post(`/children/${child.id}/authorized-pickups`, {
      full_name: 'Samir',
      relationship: 'Uncle',
      phone: '+201009876543',
      national_id: SECRET.pickupId,
    }),
    201,
  );
  const document = randomUUID();
  await kf.sql(
    `INSERT INTO media_assets (id, tenant_id, owner_type, owner_id, status, storage_key, filename,
                               mime, size_bytes, sha256, request_key, attached_at)
     VALUES ($1, $2, 'child_document', $3, 'READY', $4, 'x.pdf', 'application/pdf', 1, 'x', $5, now())`,
    [document, id, child.id, `tenants/${id}/media/${document}`, document],
  );
  await kf.sql(
    `INSERT INTO child_documents (tenant_id, child_id, doc_type, title, media_asset_id)
     VALUES ($1, $2, 'OTHER', $3, $4)`,
    [id, child.id, SECRET.documentTitle, document],
  );
  const { user: author } = await as('TEACHER', { classroomId: room });
  const reportOf = async (date, text, note) => {
    const [{ id: report }] = await kf.sql(
      `INSERT INTO daily_reports (tenant_id, child_id, branch_id, classroom_id, date)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [id, child.id, branch, room, date],
    );
    const set = (columns, ...values) =>
      kf.sql(`UPDATE daily_reports SET ${columns} WHERE id = $1`, [report, ...values]);
    await set(`status = 'DRAFTING'`);
    await set(
      `status = 'PENDING_REVIEW', content_en = $2, content_source = 'EDITED', review_note = $3`,
      text,
      note,
    );
    return { report, set };
  };
  const { set } = await reportOf('2026-09-01', SECRET.publishedText, null);
  await set(`status = 'APPROVED', approved_at = now(), approved_by = $2`, author.id);
  await set(`status = 'PUBLISHED', published_at = now()`);
  const { report } = await reportOf('2026-09-02', SECRET.draftText, SECRET.reviewNote);
  await kf.sql(
    `INSERT INTO activity_entries (tenant_id, child_id, branch_id, classroom_id, date, type, payload,
                                   payload_version, occurred_at, device_recorded_at, client_event_id,
                                   recorded_by)
     VALUES ($1, $2, $3, $4, '2026-09-02', 'NOTE', $5, 1, '2026-09-02T09:00Z', '2026-09-02T09:00Z', $6, $7)`,
    [id, child.id, branch, room, { text: SECRET.unpublishedNote }, randomUUID(), author.id],
  );
  const [{ guardian }] = await guardiansOf(child.id);
  const [{ id: medication }] = await kf.sql(
    `INSERT INTO medication_authorizations (tenant_id, child_id, medication_name, dosage, route, status,
                                            approved_at, starts_at, ends_at, window_start, window_end,
                                            signed_by, signature_ref, signed_name)
     VALUES ($1, $2, $3, '5 ml', 'oral', 'APPROVED', now(), now() - interval '2 days',
             now() + interval '2 days', '00:00', '23:59', $4, 'paper:x', 'Huda') RETURNING id`,
    [id, child.id, SECRET.medication, guardian.id],
  );
  const teacher = await as('TEACHER', { classroomId: room });
  ok(
    await teacher.post(
      '/medication-administrations',
      { client_event_id: randomUUID(), authorization_id: medication },
      undefined,
      { 'idempotency-key': randomUUID() },
    ),
    201,
  );
  const fileIncident = async (description) => {
    const [row] = await kf.sql(
      `INSERT INTO incidents (tenant_id, child_id, branch_id, classroom_id, filing_id, type,
                              severity, occurred_at, description, filed_by)
       VALUES ($1, $2, $3, $4, $5, 'FALL', 'MINOR', now(), $6, $7) RETURNING id`,
      [id, child.id, branch, room, randomUUID(), description, author.id],
    );
    return row.id;
  };
  await fileIncident(SECRET.filedIncident);
  const incident = await fileIncident(SECRET.incident);
  await kf.sql(
    `UPDATE incidents SET status = 'APPROVED', approved_at = now(), approved_by = $2 WHERE id = $1`,
    [incident, author.id],
  );
  await kf.sql(
    `UPDATE incidents SET status = 'CLOSED', closed_at = now(), closed_by = $2, close_note = $3
      WHERE id = $1`,
    [incident, author.id, SECRET.closeNote],
  );
  const parent = await parentOf(child.id);
  const [{ id: conversation }] = await kf.sql(
    `INSERT INTO conversations (tenant_id, kind, child_id, branch_id, parent_user_id, teacher_user_id)
     VALUES ($1, 'TEACHER', $2, $3, $4, $5) RETURNING id`,
    [id, child.id, branch, parent.user.id, teacher.user.id],
  );
  await kf.sql(
    `INSERT INTO messages (tenant_id, conversation_id, sender_id, from_parent, client_message_id,
                           body, deliver_at)
     VALUES ($1, $2, $3, true, $4, $5, now())`,
    [id, conversation, parent.user.id, randomUUID(), SECRET.message],
  );
  records = {
    conversation,
    incident,
    child: child.id,
    guardian: guardian.id,
    document,
    room,
    report,
    medication,
  };
  people = {
    OWNER: owner,
    BRANCH_MANAGER: manager,
    RECEPTIONIST: await as('RECEPTIONIST', { branchId: branch }),
    TEACHER: teacher,
    ACCOUNTANT: await as('ACCOUNTANT'),
    PARENT: parent,
  };
});
after(() => kf.stop());

test('the list of reads is complete', () => {
  const missing = OPERATIONS.filter(
    ({ operationId, method }) =>
      method.toUpperCase() === 'GET' &&
      /^(child|guardian|pickup|media|dailyReport|classroomActivity|classroomCare|medication|incident|conversation)/.test(
        operationId,
      ) &&
      !NOT_SERVED.includes(operationId) &&
      !(operationId in READS),
  ).map(({ operationId }) => operationId);
  assert.deepEqual(missing, []);
});

test('FL-01, FL-02, FL-05, FL-06 — no read gives a role a value it must not have', async () => {
  const found = [];
  for (const [role, person] of Object.entries(people)) {
    await kf.clearRateLimits();
    for (const [operation, path] of Object.entries(READS)) {
      let res = await person.get(path(records));
      // Without the right to the full ids, the plain list is what the role reads.
      if (operation === 'childPickupList' && res.status === 403)
        res = await person.get(path(records).split('?')[0]);
      // What is for staff holds nothing for a family, although they have the permission.
      // The desk does not learn that a teacher and a parent write to each other.
      const answers = ['PARENT', 'RECEPTIONIST'].includes(role) ? [200, 403, 404] : [200, 403];
      assert.ok(answers.includes(res.status), `${role} ${operation}: ${res.status}`);
      const text = JSON.stringify(res.body);
      for (const [name, value] of Object.entries(SECRET)) {
        const mayRead = ALLOWED[name][operation]?.includes(role) ?? false;
        assert.equal(text.includes(value), mayRead, `${name} for ${role} in ${operation}`);
        if (mayRead) found.push(name);
      }
      if (role === 'TEACHER')
        for (const key of keysOf(res.body))
          assert.doesNotMatch(key, /fee|invoice|balance|amount|price|payment|discount/i);
    }
  }
  // Every planted value was really there to be found, apart from the one nobody gets.
  assert.deepEqual(
    [...new Set(found)].sort(),
    Object.keys(SECRET)
      .filter((name) => name !== 'guardianId')
      .sort(),
  );
});

test('another family, another classroom and another branch get nothing, and it is noted', async () => {
  const { id, as, manager, form } = place;
  const elsewhere = await kf.branch(id);
  const otherRoom = await kf.classroom(id, elsewhere);
  const other = ok(
    await people.OWNER.post('/children', form({ branch_id: elsewhere, classroom_id: otherRoom })),
    201,
  );
  assert.equal((await manager.get(`/children/${other.id}`)).status, 404);
  const strangers = {
    // A parent of a child here, only not of this one.
    PARENT: await parentWith(other.id),
    TEACHER: await as('TEACHER', { classroomId: otherRoom }),
    RECEPTIONIST: await as('RECEPTIONIST', { branchId: elsewhere }),
    BRANCH_MANAGER: await as('BRANCH_MANAGER', { branchId: elsewhere }),
  };
  const ids = {
    children: records.child,
    guardians: records.guardian,
    media_assets: records.document,
    daily_reports: records.report,
    medication_authorizations: records.medication,
  };
  const probes = Object.entries(ENDPOINT_PROBES).filter(([, { table }]) => table in ids);
  assert.ok(probes.length >= 25, 'the probes of Sprint 2');
  const refusals = async () => (await kf.auditRows(id, 'SEC-PERM-002')).length;
  for (const [role, stranger] of Object.entries(strangers)) {
    await kf.clearRateLimits();
    for (const [operation, { table, method, path, body }] of probes) {
      const before = await refusals();
      const call = stranger[method.toLowerCase()];
      const res = await call(path.replace('{id}', ids[table]), named(body, ids[table]), 1, {
        'idempotency-key': randomUUID(),
      });
      const { permissionCode } = OPERATIONS.find(({ operationId }) => operationId === operation);
      const answer = `${role} ${operation}: ${res.status} ${res.body?.code}`;
      if (res.status === 403) assert.equal(res.body.code, 'PERMISSION_DENIED', answer);
      else assert.equal(res.status, 404, `${answer} (${permissionCode})`);
      assert.equal(await refusals(), before + 1, `${answer} left one entry in the audit log`);
    }
  }
  assert.equal(ok(await people.OWNER.get(`/children/${records.child}`)).status, 'ENROLLED');
});

/** `parentOf` reads the guardians as the branch manager, who does not reach that branch. */
async function parentWith(childId) {
  const [{ guardian_id: guardianId }] = await kf.sql(
    'SELECT guardian_id FROM child_guardians WHERE child_id = $1',
    [childId],
  );
  const user = await kf.user({ tenantId: place.id, role: 'PARENT' });
  await kf.sql('UPDATE guardians SET user_id = $2 WHERE id = $1', [guardianId, user.id]);
  return place.client(user);
}
