/* global __ENV, open */
/**
 * The hour in which everybody arrives (KF-S7-QA-001; SAD §13 TR-03). Runs in k6, started by
 * run.mjs. 5,000 children are checked in once each, while parents read the feed, the gates
 * read their lists and the owners open the dashboard.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { SharedArray } from 'k6/data';

const people = new SharedArray('people', () => [JSON.parse(open('/load/people.json'))])[0];
const RATE = Number(__ENV.RATE || 20);
/** After the hour itself: how many arrivals a second one process takes before it is late. */
const STEPS = [30, 45, 60].map((rate, i) => ({ rate, seconds: 15, starts: i * 15 }));
const AT_ONCE = 10;
const BURST = __ENV.BURST === '1';
const BASE = __ENV.BASE;
const total = people.arrivals.length;
const climbing = STEPS.reduce((sum, { rate, seconds }) => sum + rate * seconds, 0);
const steady = total - climbing;
const seconds = Math.ceil(steady / RATE);

const reads = (rate, run) => ({
  executor: 'constant-arrival-rate',
  exec: run,
  rate,
  timeUnit: '1s',
  duration: `${seconds}s`,
  preAllocatedVUs: rate * 2,
  maxVUs: rate * 10,
});
export const options = {
  batch: AT_ONCE,
  batchPerHost: AT_ONCE,
  summaryTrendStats: ['count', 'med', 'p(95)', 'p(99)', 'max'],
  scenarios: BURST
    ? {
        arrivals: {
          executor: 'per-vu-iterations',
          exec: 'burst',
          // Each sends 10 side by side: 5,000 of k6's own users need more memory than a laptop has.
          vus: total / AT_ONCE,
          iterations: 1,
          maxDuration: '5m',
        },
      }
    : {
        arrivals: {
          executor: 'constant-arrival-rate',
          exec: 'arrive',
          rate: RATE,
          timeUnit: '1s',
          duration: `${seconds}s`,
          preAllocatedVUs: RATE,
          maxVUs: RATE * 20,
        },
        ...Object.fromEntries(
          STEPS.map(({ rate, seconds: lasts, starts }, i) => [
            `step_${rate}`,
            {
              executor: 'constant-arrival-rate',
              exec: 'climb',
              env: {
                RATE: String(rate),
                FIRST: String(
                  steady + STEPS.slice(0, i).reduce((sum, it) => sum + it.rate * it.seconds, 0),
                ),
              },
              rate,
              timeUnit: '1s',
              startTime: `${seconds + 5 + starts}s`,
              duration: `${lasts}s`,
              preAllocatedVUs: rate * 2,
              maxVUs: rate * 10,
            },
          ]),
        ),
        feed: reads(20, 'feed'),
        gate: reads(5, 'gate'),
        dashboard: reads(5, 'dashboard'),
      },
  thresholds: BURST
    ? { checks: ['rate==1'] }
    : {
        'checks{scenario:arrivals}': ['rate>0.999'],
        'checks{scenario:feed}': ['rate>0.999'],
        'checks{scenario:gate}': ['rate>0.999'],
        'checks{scenario:dashboard}': ['rate>0.999'],
        // Only so that the summary has them.
        ...Object.fromEntries(
          STEPS.flatMap(({ rate }) => [
            [`http_req_duration{name:climb_${rate}}`, ['max>=0']],
            [`checks{scenario:step_${rate}}`, ['rate>=0']],
          ]),
        ),
        ...Object.fromEntries(
          ['arrive', 'feed', 'gate', 'dashboard'].map((name) => [
            `http_req_duration{name:${name}}`,
            ['p(95)<300', 'p(99)<800'],
          ]),
        ),
      },
};

const headers = (token) => ({
  authorization: `Bearer ${token}`,
  'content-type': 'application/json',
});
const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function arrive() {
  const at = exec.scenario.iterationInTest;
  if (at < steady) checkIn(at, 'arrive');
}
export function climb() {
  const nth = exec.scenario.iterationInTest;
  const at = Number(__ENV.FIRST) + nth;
  // k6 may start one more than the rate says, and that child belongs to the next step.
  if (nth < Number(__ENV.RATE) * STEPS[0].seconds) checkIn(at, `climb_${__ENV.RATE}`);
}
/** All at once. One that is refused, or finds no connection, waits and sends the same again. */
export function burst() {
  const first = exec.scenario.iterationInTest * AT_ONCE;
  let left = Array.from({ length: AT_ONCE }, (_, i) => arrival(first + i, 'arrive'));
  while (left.length > 0) {
    const answers = http.batch(left);
    const busy = answers.map(({ status }) => status === 503 || status === 0);
    answers.forEach((res, i) => {
      if (!busy[i]) check(res, { 'checked in': ({ status }) => status === 201 });
    });
    left = left.filter((_, i) => busy[i]);
    if (left.length > 0)
      sleep(Number(answers[busy.indexOf(true)].headers['Retry-After'] || 5) * (1 + Math.random()));
  }
}
function arrival(at, name) {
  const { child, token } = people.arrivals[at];
  return {
    method: 'POST',
    url: `${BASE}/attendance-events`,
    body: JSON.stringify({
      child_id: child,
      direction: 'CHECK_IN',
      client_event_id: uuid(),
      device_recorded_at: new Date().toISOString(),
    }),
    params: {
      headers: { ...headers(people.tokens[token]), 'idempotency-key': uuid() },
      tags: { name },
      timeout: '120s',
    },
  };
}
function checkIn(at, name) {
  const { url, body, params } = arrival(at, name);
  check(http.post(url, body, params), { 'checked in': ({ status }) => status === 201 });
}
const read = (name, path, token) => {
  const res = http.get(`${BASE}${path}`, { headers: headers(token), tags: { name } });
  check(res, { [name]: ({ status }) => status === 200 });
};
export function feed() {
  const { child, token } = pick(people.parents);
  read('feed', `/children/${child}/feed`, token);
}
export function gate() {
  const { branch, token } = pick(people.gates);
  read('gate', `/branches/${branch}/presence`, token);
}
export function dashboard() {
  read('dashboard', '/analytics/overview', pick(people.owners));
}

export function handleSummary(data) {
  return { '/load/summary.json': JSON.stringify(data) };
}
