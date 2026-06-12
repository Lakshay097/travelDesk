// /api/lookup.js
import crypto from 'crypto';

const COOKIE_NAME = 'pw_session';
const JOTFORM_BASE = 'https://pw.jotform.com/API';
const PAGE_LIMIT = 1000;
const LOOKBACK_DAYS = 14;

function parseCookies(req) {
  const cookieHeader = req.headers.cookie || '';
  return Object.fromEntries(
    cookieHeader
      .split(';')
      .map(v => v.trim())
      .filter(Boolean)
      .map(v => {
        const i = v.indexOf('=');
        return [
          decodeURIComponent(v.slice(0, i)),
          decodeURIComponent(v.slice(i + 1))
        ];
      })
  );
}

function verifySessionToken(token) {
  try {
    if (!token) return null;

    const secret = process.env.SESSION_SECRET;
    if (!secret) throw new Error('SESSION_SECRET is not configured');

    const [payloadB64, sig] = token.split('.');
    if (!payloadB64 || !sig) return null;

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payloadB64)
      .digest('base64url');

    if (sig !== expectedSig) return null;

    const json = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    );

    if (!json?.email || !json?.exp) return null;
    if (Date.now() > json.exp) return null;
    if (!String(json.email).toLowerCase().endsWith('@pw.live')) return null;

    return json;
  } catch {
    return null;
  }
}

function normalize(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function valuesMatch(a, b) {
  return normalize(a) === normalize(b);
}

function valueContains(a, b) {
  return normalize(a).includes(normalize(b));
}

function getAnswers(submission) {
  return submission?.answers || {};
}

function parseOptionsArray(optionsArray) {
  if (!optionsArray) return null;
  if (typeof optionsArray === 'object') return optionsArray;

  try {
    return JSON.parse(optionsArray);
  } catch {
    return null;
  }
}

function unwrapOptionKey(raw) {
  const value = String(raw ?? '').trim();
  const match = value.match(/^\{?([^{}]+)\}?$/);
  return match ? match[1] : value;
}

function getAnswerDisplayValue(item) {
  if (!item) return '';

  const raw = item.answer;
  if (raw == null) return '';

  if (item.type === 'control_radio' || item.type === 'control_dropdown') {
    const options = parseOptionsArray(item.options_array || item.options);
    const key = unwrapOptionKey(raw);

    if (options && options[key]?.value) {
      return options[key].value;
    }
  }

  return raw;
}

function findAnswerItemByField(submission, fieldName) {
  const answers = getAnswers(submission);
  const target = normalize(fieldName);

  for (const key of Object.keys(answers)) {
    const item = answers[key];
    const name = normalize(item?.name);
    const text = normalize(item?.text);

    if (name === target || text === target) {
      return item;
    }
  }

  return null;
}

function findAnswerByField(submission, fieldName) {
  const item = findAnswerItemByField(submission, fieldName);
  return getAnswerDisplayValue(item);
}

function findAnswerByQid(submission, qid) {
  const answers = getAnswers(submission);
  return answers[String(qid)] || null;
}

function parseWidgetAnswer(submission, fieldName) {
  const item = findAnswerItemByField(submission, fieldName);
  if (!item?.answer) return null;

  try {
    return typeof item.answer === 'string'
      ? JSON.parse(item.answer)
      : item.answer;
  } catch {
    return null;
  }
}

function getOverallStatusInfo(submission) {
  const item =
    findAnswerByQid(submission, 34) ||
    findAnswerItemByField(submission, 'Overall Status');

  if (!item) {
    return { raw: '', key: '', label: '' };
  }

  const raw = String(item.answer ?? '').trim();
  const key = unwrapOptionKey(raw);
  const options = parseOptionsArray(item.options_array || item.options);
  const label = options?.[key]?.value || raw;

  return { raw, key, label };
}

function getApprovers(submission) {
  const answers = getAnswers(submission);

  return {
    l1:
      answers['166']?.answer ||
      answers['11']?.answer ||
      findAnswerByField(submission, 'L1 Approver') ||
      '',
    l2:
      answers['167']?.answer ||
      answers['12']?.answer ||
      findAnswerByField(submission, 'L2 Approver') ||
      '',
    hod:
      answers['174']?.answer ||
      answers['165']?.answer ||
      findAnswerByField(submission, 'HOD Approver') ||
      findAnswerByField(submission, 'CXO') ||
      ''
  };
}

function getApproverActionFromFields(submission, role) {
  const candidates = {
    l1:  ['L1 Approval Status', 'L1 Approver Status', 'L1 Action', 'L1 Status'],
    l2:  ['L2 Approval Status', 'L2 Approver Status', 'L2 Action', 'L2 Status'],
    hod: ['HOD Approval Status', 'HOD Approver Status', 'HOD Action', 'HOD Status',
          'CXO Approval Status', 'CXO Action', 'CXO Status'],
    cxo: ['CXO Approval Status', 'CXO Action', 'CXO Status',
          'HOD Approval Status', 'HOD Action'],
  };
  for (const fieldName of (candidates[role] || [])) {
    const val = normalize(findAnswerByField(submission, fieldName));
    if (val) return val;
  }
  return '';
}

function getApprovalPendingStage(submission) {
  const workflowStatus     = String(submission?.workflowStatus || '').trim();
  const workflowActionText = String(submission?.workflowStatusDetails?.text || '').trim();
  const overall            = getOverallStatusInfo(submission);
  const approvers          = getApprovers(submission);

  if (overall.key === 'hsgb3xk1njm' || normalize(overall.label) === 'done') {
    return 'Done';
  }
  if (overall.key === 'tohiovnljo' || normalize(overall.label) === 'pending from vendor') {
    return 'Pending from Vendor';
  }
  if (overall.key === 'wtmcwp100nb' || normalize(overall.label) === 'on hold') {
    return 'On Hold';
  }
  if (overall.key === 'tlj6i15afe' || normalize(overall.label) === 'cancelled by user') {
    return 'Cancelled by User';
  }
  if (overall.key === '97xnzaxfcnf' || normalize(overall.label) === 'declined by admin') {
    return 'Declined by Admin';
  }

  const isActive =
    workflowStatus === 'ACTIVE' ||
    workflowStatus === 'Approve' ||
    workflowActionText === 'Approve' ||
    normalize(submission?.status) === 'active';

  if (isActive) {
    const { l1, l2, hod } = approvers;

    const l1Action  = getApproverActionFromFields(submission, 'l1');
    const l2Action  = getApproverActionFromFields(submission, 'l2');
    const hodAction = getApproverActionFromFields(submission, 'hod');

    const isDone   = v => v === 'approved';
    const isDenied = v => v === 'declined' || v === 'denied';

    if (hod && !l1) {
      if (isDenied(hodAction)) return `Declined by HOD: ${hod}`;
      if (isDone(hodAction))   return 'Done';
      return `Pending with HOD: ${hod}`;
    }

    if (l1 && !l2 && !hod) {
      if (isDenied(l1Action)) return `Declined by L1: ${l1}`;
      if (isDone(l1Action))   return 'Done';
      return `Pending with L1: ${l1}`;
    }

    if (l1 && l2 && !hod) {
      if (isDenied(l1Action))  return `Declined by L1: ${l1}`;
      if (!isDone(l1Action))   return `Pending with L1: ${l1}`;
      if (isDenied(l2Action))  return `Declined by L2: ${l2}`;
      if (isDone(l2Action))    return 'Done';
      return `Pending with L2: ${l2}`;
    }

    if (l1 && hod && !l2) {
      if (isDenied(l1Action))  return `Declined by L1: ${l1}`;
      if (!isDone(l1Action))   return `Pending with L1: ${l1}`;
      if (isDenied(hodAction)) return `Declined by HOD: ${hod}`;
      if (isDone(hodAction))   return 'Done';
      return `Pending with HOD: ${hod}`;
    }

    if (l1 && l2 && hod) {
      if (isDenied(l1Action))  return `Declined by L1: ${l1}`;
      if (!isDone(l1Action))   return `Pending with L1: ${l1}`;
      if (isDenied(l2Action))  return `Declined by L2: ${l2}`;
      if (!isDone(l2Action))   return `Pending with L2: ${l2}`;
      if (isDenied(hodAction)) return `Declined by HOD: ${hod}`;
      if (isDone(hodAction))   return 'Done';
      return `Pending with HOD: ${hod}`;
    }
  }

  return 'Unknown';
}

function getDisplayStatus(submission) {
  const overall = getOverallStatusInfo(submission);
  const workflowStatus   = normalize(submission?.workflowStatus);
  const submissionStatus = normalize(submission?.status);

  if (overall.key === 'hsgb3xk1njm' || normalize(overall.label) === 'done') {
    return 'Completed';
  }
  if (overall.key === 'tohiovnljo' || normalize(overall.label) === 'pending from vendor') {
    return 'Pending';
  }
  if (overall.key === 'wtmcwp100nb' || normalize(overall.label) === 'on hold') {
    return 'On Hold';
  }
  if (overall.key === 'tlj6i15afe' || normalize(overall.label) === 'cancelled by user') {
    return 'Cancelled';
  }
  if (overall.key === '97xnzaxfcnf' || normalize(overall.label) === 'declined by admin') {
    return 'Rejected';
  }

  if (workflowStatus === 'approve') return 'Approved';
  if (workflowStatus === 'deny' || workflowStatus === 'denied') return 'Rejected';
  if (submissionStatus === 'active') return 'Waiting for Approval';

  return 'Unknown';
}

function getLookupValues(submission) {
  const overall = getOverallStatusInfo(submission);

  return {
    id:               submission?.id || '',
    requestId:        findAnswerByField(submission, 'Unique ID') || '',
    initialRequestId: findAnswerByField(submission, 'Initial Request ID') || '',
    employeeId:       findAnswerByField(submission, 'EmployeeID') || '',
    officialEmail:    findAnswerByField(submission, 'Official Email Id') || '',
    fullName:         findAnswerByField(submission, 'Full Name') || '',
    workflowStatus:     submission?.workflowStatus || '',
    workflowActionText: submission?.workflowStatusDetails?.text || '',
    overallStatus:      overall.label || '',
    overallStatusKey:   overall.key   || '',
    displayStatus:      getDisplayStatus(submission),
    pendingStage:       getApprovalPendingStage(submission)
  };
}

function submissionContainsValue(submission, target, { partial = false } = {}) {
  const answers  = getAnswers(submission);
  const values   = getLookupValues(submission);
  const approvers = getApprovers(submission);
  const needle   = normalize(target);

  const topLevelValues = [
    submission?.id,
    submission?.form_id,
    submission?.status,
    submission?.workflowStatus,
    submission?.workflowStatusDetails?.text,
    values.requestId,
    values.initialRequestId,
    values.employeeId,
    values.officialEmail,
    values.fullName,
    values.overallStatus,
    values.displayStatus,
    values.pendingStage,
    approvers.l1,
    approvers.l2,
    approvers.hod
  ];

  for (const val of topLevelValues) {
    const hay = normalize(val);
    if (!hay) continue;
    if (partial ? hay.includes(needle) : hay === needle) return true;
  }

  for (const key of Object.keys(answers)) {
    const item = answers[key];
    const val  = getAnswerDisplayValue(item);

    if (val == null) continue;

    if (
      typeof val === 'string' ||
      typeof val === 'number' ||
      typeof val === 'boolean'
    ) {
      const hay = normalize(val);
      if (partial ? hay.includes(needle) : hay === needle) return true;
    }

    if (Array.isArray(val)) {
      const found = val.some(x => {
        const hay = normalize(x);
        return partial ? hay.includes(needle) : hay === needle;
      });
      if (found) return true;
    }

    if (typeof val === 'object' && !Array.isArray(val)) {
      for (const nested of Object.values(val)) {
        const hay = normalize(nested);
        if (partial ? hay.includes(needle) : hay === needle) return true;
      }
    }
  }

  return false;
}

async function fetchWorkflowSteps({ apiKey, instanceId, submissionId }) {
  const idToUse = submissionId || instanceId;
  if (!idToUse) return [];

  try {
    // ── 1. Submission thread endpoint (primary) ─────────────────
    const threadUrl = new URL(`${JOTFORM_BASE}/submission/${idToUse}/thread`);
    threadUrl.searchParams.set('apiKey', apiKey);

    const threadRes = await fetch(threadUrl.toString());
    if (threadRes.ok) {
      const threadData = await threadRes.json();

      let threadList = [];
      if (Array.isArray(threadData)) {
        threadList = threadData;
      } else if (threadData && typeof threadData === 'object') {
        threadList =
          threadData.content ??
          threadData.thread  ??
          threadData.data    ??
          [];
      }

      if (Array.isArray(threadList) && threadList.length > 0) {
        const approvalEvents = threadList
          .filter(ev => ev?.actionType === 'APPROVE_REJECT')
          .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

        const steps = approvalEvents.map((ev, idx) => {
          const details = ev.actionDetails || {};
          const email =
            (details.assigneeEmail || ev.user?.email || '').toLowerCase().trim();

          const rawAction = (details.type || details.text || '').toUpperCase();
          let action = '';
          if (rawAction === 'APPROVE' || rawAction === 'APPROVED') action = 'APPROVE';
          else if (
            rawAction === 'REJECT' || rawAction === 'DENY' ||
            rawAction === 'DENIED' || rawAction === 'REJECTED'
          ) action = 'DENY';

          if (!action && details.outcomeID != null) {
            action = String(details.outcomeID) === '1' ? 'APPROVE' : 'DENY';
          }

          return {
            email,
            action,
            actionDate: ev.timestamp || '',
            stepId:     String(ev.elementID || idx),
            stepOrder:  idx,
            actorEmail: (ev.user?.email || '').toLowerCase().trim(),
            actorName:  ev.user?.name  || '',
            raw:        details,
          };
        });

        if (steps.length > 0) return steps;
        return [];
      }
    }

    // ── 2. Workflow-instance fallback ───────────────────────────
    if (!instanceId) return [];
    const url = new URL(`${JOTFORM_BASE}/workflow-instance/${instanceId}`);
    url.searchParams.set('apiKey', apiKey);
    const response = await fetch(url.toString());
    if (!response.ok) return [];
    const data = await response.json();
    if (data?.responseCode !== 200) return [];

    const steps = data?.content?.steps || data?.content || [];
    if (!Array.isArray(steps)) return [];

    return steps.flatMap(step => {
      const assignees = Array.isArray(step.assignees) ? step.assignees : [];
      return assignees.map(a => ({
        email:      (a.email   || '').toLowerCase().trim(),
        action:     (a.action  || step.action || '').toUpperCase(),
        actionDate: a.actionDate || '',
        stepId:     step.stepID  || step.id || '',
        stepOrder:  step.order   || step.sortOrder || 0,
      }));
    });
  } catch {
    return [];
  }
}

async function fetchSubmissionPage({ apiKey, formId, offset, limit, cutoffDate }) {
  const url = new URL(`${JOTFORM_BASE}/form/${formId}/submissions`);
  url.searchParams.set('apiKey', apiKey);
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', String(offset));
  url.searchParams.set('orderby[created_at]', 'desc');

  // Ask Jotform to pre-filter server-side — reduces payload size significantly
  if (cutoffDate) {
    url.searchParams.set(
      'filter[created_at][gt]',
      cutoffDate.toISOString().slice(0, 10)   // "YYYY-MM-DD"
    );
  }

  const response = await fetch(url.toString());
  const text     = await response.text();

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Invalid response from Jotform');
  }

  if (!response.ok || data?.responseCode !== 200) {
    throw new Error(data?.message || 'Failed to fetch submissions from Jotform');
  }

  return data?.content || [];
}

function matchSubmission(submission, queryId, field, partial) {
  const values = getLookupValues(submission);

  if (field) {
    const requestedField = normalize(field);
    let fieldValue = '';

    if      (requestedField === 'displaystatus')      fieldValue = values.displayStatus;
    else if (requestedField === 'overallstatus')       fieldValue = values.overallStatus;
    else if (requestedField === 'workflowstatus')      fieldValue = values.workflowStatus;
    else if (requestedField === 'pendingstage')        fieldValue = values.pendingStage;
    else if (requestedField === 'requestid')           fieldValue = values.requestId;
    else if (requestedField === 'initialrequestid')    fieldValue = values.initialRequestId;
    else if (requestedField === 'employeeid')          fieldValue = values.employeeId;
    else if (requestedField === 'officialemail')       fieldValue = values.officialEmail;
    else if (requestedField === 'fullname')            fieldValue = values.fullName;
    else fieldValue = findAnswerByField(submission, field);

    if (!String(fieldValue || '').trim()) return false;

    return partial
      ? valueContains(fieldValue, queryId)
      : valuesMatch(fieldValue, queryId);
  }

  return submissionContainsValue(submission, queryId, { partial });
}

async function buildResponse(submission, apiKey) {
  const values    = getLookupValues(submission);
  const approvers = getApprovers(submission);

  const travelerDetails    = parseWidgetAnswer(submission, "Traveler's Details");
  const bookingDetails     = parseWidgetAnswer(submission, 'Booking Details');
  const stayDetails        = parseWidgetAnswer(submission, 'Stay Reservation Details');
  const stayBooking        = parseWidgetAnswer(submission, 'Stay Booking Details');
  const guestDetails       = parseWidgetAnswer(submission, 'Guest Details');
  const eventDetails       = parseWidgetAnswer(submission, 'Event Details');
  const newEmployeeDetails = parseWidgetAnswer(submission, 'New Employee Details');
  const studentDetails     = parseWidgetAnswer(submission, 'Student Details');

  const instanceId   = submission?.workflowInstanceID || '';
  const submissionId = submission?.id || '';

  let workflowSteps = [];
  let threadSummary = { lastActor: null, terminalEvent: null };

  if (apiKey) {
    workflowSteps = await fetchWorkflowSteps({ apiKey, instanceId, submissionId });

    try {
      const threadUrl = `${JOTFORM_BASE}/submission/${submissionId}/thread?apiKey=${encodeURIComponent(apiKey)}`;
      const threadRes = await fetch(threadUrl);
      if (threadRes.ok) {
        const threadData = await threadRes.json();
        let threadList = [];
        if (Array.isArray(threadData)) threadList = threadData;
        else if (threadData && typeof threadData === 'object') {
          threadList = threadData.content ?? threadData.thread ?? threadData.data ?? [];
        }

        if (Array.isArray(threadList) && threadList.length > 0) {
          const sorted = [...threadList].sort(
            (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
          );

          const completeEv = sorted.findLast(ev => ev?.actionType === 'COMPLETE');
          if (completeEv) {
            const actor = completeEv.user?.email || completeEv.user?.name || '';
            threadSummary.terminalEvent = 'COMPLETE';
            threadSummary.lastActor     = actor;
            threadSummary.lastActorName = completeEv.user?.name || '';
            threadSummary.lastActorDate = completeEv.timestamp  || '';
          }

          const rejectEv = sorted.find(ev => {
            if (ev?.actionType !== 'APPROVE_REJECT') return false;
            const d      = ev.actionDetails || {};
            const raw    = (d.type || d.text || '').toUpperCase();
            if (raw === 'REJECT' || raw === 'DENY' || raw === 'DENIED' || raw === 'REJECTED') return true;
            if (d.outcomeID != null && String(d.outcomeID) !== '1') return true;
            return false;
          });
          if (rejectEv) {
            const d = rejectEv.actionDetails || {};
            threadSummary.rejectedBy     = (d.assigneeEmail || rejectEv.user?.email || '').toLowerCase().trim();
            threadSummary.rejectedByName = rejectEv.user?.name || '';
            threadSummary.rejectedAt     = rejectEv.timestamp  || '';
          }
        }
      }
    } catch { /* non-fatal */ }
  }

  return {
    // ── Identity ────────────────────────────────────────────────
    id:        submission?.id       || '',
    formId:    submission?.form_id  || '',
    createdAt: submission?.created_at || '',
    updatedAt: submission?.updated_at || '',

    // ── Request metadata ────────────────────────────────────────
    requestId:            values.requestId,
    initialRequestId:     values.initialRequestId,
    typeOfRequest:        findAnswerByField(submission, 'Type of Request')                      || '',
    reservation:          findAnswerByField(submission, 'Reservation')                          || '',
    requestFor:           findAnswerByField(submission, 'Request For')                          || '',
    urgency:              findAnswerByField(submission, 'Please indicate request urgency.')     || '',
    reasonOfTravel:       findAnswerByField(submission, 'Reason Of Travel')                     || '',
    othersReasonOfTravel: findAnswerByField(submission, 'Others(Reason Of Travel)')             || '',
    submittingOnBehalf:   findAnswerByField(submission, "Submitting on Someone's Behalf?")      || '',
    needOfStay:           findAnswerByField(submission, 'Need of Stay?')                        || '',

    // ── Person ──────────────────────────────────────────────────
    employeeId:    values.employeeId,
    fullName:      values.fullName,
    officialEmail: values.officialEmail,
    memberPwid:    findAnswerByField(submission, 'Member PWID who will use this service') || '',
    department:    findAnswerByField(submission, 'Department')   || '',
    designation:   findAnswerByField(submission, 'Designation')  || '',
    costCenter:    findAnswerByField(submission, 'Cost center')  || '',

    // ── Status ──────────────────────────────────────────────────
    submissionStatus:   submission?.status || '',
    workflowStatus:     values.workflowStatus,
    workflowActionText: values.workflowActionText,
    overallStatus:      values.overallStatus,
    displayStatus:      values.displayStatus,
    pendingStage:       values.pendingStage,
    spent:              findAnswerByField(submission, 'Spent') || '',

    // ── Approval flow ───────────────────────────────────────────
    approvalFlow: {
      workflowInstanceId: submission?.workflowInstanceID || '',
      currentStage:       values.pendingStage,
      approvers: {
        l1:  approvers.l1,
        l2:  approvers.l2,
        hod: approvers.hod
      },
      approverActions: {
        l1:  getApproverActionFromFields(submission, 'l1'),
        l2:  getApproverActionFromFields(submission, 'l2'),
        hod: getApproverActionFromFields(submission, 'hod'),
      },
      steps: workflowSteps,
      threadSummary,
    },

    // ── Travel & stay details ────────────────────────────────────
    travelerDetails,
    bookingDetails,
    stayDetails,
    stayBooking,
    guestDetails,
    eventDetails,
    newEmployeeDetails,
    studentDetails,

    // ── Raw submission ───────────────────────────────────────────
    raw: submission
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const cookies = parseCookies(req);
    const session = verifySessionToken(cookies[COOKIE_NAME]);

    if (!session) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { id, field, partial } = req.query;
    const queryId = String(id || '').trim();

    if (!queryId) {
      return res.status(400).json({
        error: 'Missing required query parameter: id'
      });
    }

    const JOTFORM_API_KEY = process.env.JOTFORM_API_KEY;
    const JOTFORM_FORM_ID = process.env.JOTFORM_FORM_ID;

    if (!JOTFORM_API_KEY || !JOTFORM_FORM_ID) {
      return res.status(500).json({
        error: 'Jotform is not configured on the server'
      });
    }

    const fieldName    = String(field   || '').trim() || null;
    const allowPartial = String(partial || '').toLowerCase() === 'true';

    // ── 14-day window ────────────────────────────────────────────
    const cutoffDate = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

    let offset  = 0;
    let matched = null;

    while (true) {
      const submissions = await fetchSubmissionPage({
        apiKey:  JOTFORM_API_KEY,
        formId:  JOTFORM_FORM_ID,
        offset,
        limit:   PAGE_LIMIT,
        cutoffDate,          // passed to server-side filter param
      });

      if (!submissions.length) break;

      // Client-side safety net: discard anything the server may have slipped through
      const recent = submissions.filter(
        sub => new Date(sub?.created_at || 0) >= cutoffDate
      );

      matched = recent.find(sub =>
        matchSubmission(sub, queryId, fieldName, allowPartial)
      );

      if (matched) break;

      // Since results are desc by created_at, once we see anything older than
      // the cutoff every subsequent page will be older too — stop early.
      const hitOldData = submissions.some(
        sub => new Date(sub?.created_at || 0) < cutoffDate
      );
      if (hitOldData) break;

      if (submissions.length < PAGE_LIMIT) break;
      offset += PAGE_LIMIT;
    }

    if (!matched) {
      return res.status(404).json({
        error:       'No matching request found',
        searchedFor: queryId,
        field:       fieldName,
        partial:     allowPartial,
        window:      `Last ${LOOKBACK_DAYS} days`
      });
    }

    return res.status(200).json(await buildResponse(matched, JOTFORM_API_KEY));
  } catch (err) {
    return res.status(500).json({
      error: err?.message || 'Internal server error'
    });
  }
}