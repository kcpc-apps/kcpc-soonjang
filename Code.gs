/**
 * 순장 서포트 대시보드 — 파일럿 뼈대 (가입 폼 · 승인 · 역할 게이트)
 *
 * 흐름:
 *  - kcpc.org 계정이 아니면 안내 화면(notice)
 *  - members에 행이 없으면 가입 폼(signup)
 *  - status=pending이면 승인 대기 안내, rejected면 반려 안내(gate)
 *  - status=approved면 역할(leader/pastor/admin)에 따라 index + 게이트 스크립트 주입
 * 소유자(youngmin.ma@kcpc.org)는 항상 관리자로 취급한다.
 * 소유자 전용 UAT 훅: ?testas=form|pending|leader|pastor (소유자 접속 시에만 적용)
 *
 * 최초 1회: 편집기에서 setupSheet()를 실행해 새 권한(Drive/Sheets/Mail)을 승인하고
 * 운영 시트를 생성해야 한다. 그 전에는 kcpc 사용자에게 "준비 중" 안내가 나간다.
 */

var OWNER_EMAIL = 'youngmin.ma@kcpc.org';
var SHEET_FOLDER_ID = '1ASjqW4EBbrMAF4hEnuSpcjp4b_ZMdUqm'; // 공유 드라이브 목양1사역원 > 소그룹훈련부
var SHEET_NAME = '순장 서포트 파일럿 시트';
var SHEET_PROP_KEY = 'PILOT_SHEET_ID';
var APP_TITLE = '순장 서포트 대시보드 · 목양사역원';

var COMMUNITIES = ['훈련부', '8B', '8A'];
var GROUPS_8A = ['김성준', '뉴', '단', '사랑꾼', '오태용', '오순도순', 'ON', 'See you'];

var TAB_SPECS = {
  members: ['id', 'email', 'name', 'name_en', 'community', 'group_name', 'role', 'role_extra',
            'service_start', 'phone', 'meeting_day', 'meeting_time', 'meeting_cycle',
            'meeting_pattern', 'training_status', 'training_year', 'status',
            'created_at', 'approved_at', 'approved_by',
            'serving_status', 'return_plan', 'return_ym', 'contact_ok',
            'care_burden', 'care_help', 'updated_at', 'pending_change'],
  breaks: ['id', 'member_id', 'start_ym', 'end_ym'],
  messages: ['id', 'week_key', 'community', 'author_email', 'content', 'updated_at'],
  notes: ['id', 'from_email', 'content', 'reply', 'reply_by', 'status', 'created_at', 'replied_at'],
  backup_log: ['id', 'backed_at', 'tab_counts', 'source_modified', 'copy_id']
};

/* ================= 진입점 ================= */

function doGet(e) {
  var email = getSessionEmail();
  if (!email || !email.endsWith('@kcpc.org')) {
    return HtmlService.createHtmlOutputFromFile('notice');
  }
  var isOwner = (email === OWNER_EMAIL);
  var testas = '';
  try { testas = (e && e.parameter && e.parameter.testas) || ''; } catch (err2) { testas = ''; }

  try {
    var ss = getOrCreateSheet();
    seedMinistryAdmins(ss);
    seedPilotParticipants(ss);
    var member = findMemberByEmail(ss, email);
    if (isOwner) member = ensureOwnerSeed(ss, member);

    // 소유자 전용 테스트 훅 (다른 사용자에게는 무시)
    if (isOwner && testas) {
      if (testas === 'form') return serveSignup(email);
      if (testas === 'pending') return serveGate('pending', email, member);
      if (testas === 'leader') {
        return serveIndex({ email: email, name: member.name, role: 'leader',
                            community: member.community, test: true });
      }
      if (testas === 'pastor') {
        var repT = findRepLeader(ss, '8B');
        return serveIndex({ email: email, name: member.name, role: 'pastor',
                            community: '8B', rep: repT, test: true });
      }
    }

    if (!member) return serveSignup(email);
    if (member.status === 'pending') return serveGate('pending', email, member);
    if (member.status === 'rejected') return serveGate('rejected', email, member);

    var role = isOwner ? 'admin' : (member.role || 'leader');
    var boot = { email: email, name: member.name, role: role, community: member.community || '' };
    if (role === 'pastor') boot.rep = findRepLeader(ss, member.community);
    return serveIndex(boot);
  } catch (err) {
    // 운영 시트 미생성/권한 미승인 등 — 준비 중 안내로 폴백
    try { console.log('doGet fallback: ' + err); } catch (e3) {}
    return serveGate('setup', email, null);
  }
}

/** 편집기에서 1회 실행: 권한 승인 + 운영 시트 생성 + 소유자 시드. 시트 URL을 로그로 반환. */
function setupSheet() {
  var ss = getOrCreateSheet();
  var member = findMemberByEmail(ss, OWNER_EMAIL);
  ensureOwnerSeed(ss, member);
  console.log('Sheet ready: ' + ss.getUrl());
  return ss.getUrl();
}

/* ================= 서빙 ================= */

function serveIndex(boot) {
  var html = HtmlService.createHtmlOutputFromFile('index').getContent();
  var gateJs = HtmlService.createHtmlOutputFromFile('gateclient').getContent();
  var bootJson = JSON.stringify(boot || {}).replace(/</g, '\\u003c');
  var inject = '<script>window.__BOOT__=' + bootJson + ';</script>' + gateJs;
  html = html.replace('</body>', inject + '\n</body>');
  return HtmlService.createHtmlOutput(html);
}

function serveSignup(email) {
  var html = HtmlService.createHtmlOutputFromFile('signup').getContent();
  var info = { email: email, appUrl: ScriptApp.getService().getUrl(), groups8a: GROUPS_8A };
  var inject = '<script>window.__SIGNUP__=' + JSON.stringify(info).replace(/</g, '\\u003c') + ';</script>';
  // 페이지 자체 스크립트보다 먼저 실행되어야 하므로 </body>가 아닌 <head>에 주입한다.
  // (</body> 앞에 넣으면 페이지 스크립트가 먼저 실행돼 __SIGNUP__을 읽지 못한다.)
  html = html.replace('</head>', inject + '\n</head>');
  return HtmlService.createHtmlOutput(html);
}

function serveGate(status, email, member) {
  var html = HtmlService.createHtmlOutputFromFile('gate').getContent();
  var info = { status: status, email: email, name: member ? member.name : '',
               appUrl: ScriptApp.getService().getUrl() };
  var inject = '<script>window.__GATE__=' + JSON.stringify(info).replace(/</g, '\\u003c') + ';</script>';
  // gate.html의 자체 스크립트가 __GATE__를 읽어 화면을 고르므로, 그 스크립트보다
  // 먼저 실행되는 <head>에 주입해야 한다. (</body> 앞 주입 시 스크립트 순서가
  // 뒤집혀 status를 못 읽고 항상 'setup'(준비 중) 화면으로 폴백하던 결함 수정.)
  html = html.replace('</head>', inject + '\n</head>');
  return HtmlService.createHtmlOutput(html);
}

/* ================= 클라이언트 호출 함수 ================= */

/** 가입 신청 제출 (가입 폼에서 google.script.run으로 호출) */
function submitSignup(payload) {
  var email = getSessionEmail();
  if (!email || !email.endsWith('@kcpc.org')) throw new Error('kcpc.org 로그인이 필요합니다.');
  return saveSignup_(email, payload, false);
}

var SERVING_STATUSES = ['활동 중', '휴직 중'];
var CARE_BURDENS = ['여유 있음', '보통', '버거움', '도움이 필요함'];
var CARE_HELP_AREAS = ['순원 돌봄', '모임 인도', '보고서·행정', '가정 심방', '기도 지원', '멘토 연결'];

/** 가입 저장 본체. silent=true면 관리자 알림 메일을 보내지 않는다 (셀프테스트용).
 *  온보딩 확정 구성(2026-11-08): 상태 분기, 필수 승격, 휴직 블록을 여기서 강제한다. */
/* 가입·본인 수정 공통 검증: 확정 구성(2026-11-08)의 필수·분기 규칙을 한곳에서 강제한다.
   활동 중이면 모임 문항이 필수이고 휴직 중이면 받지 않으며, 휴직 블록은 휴직 중일 때만 채운다. */
function validateSignupPayload_(payload) {
  payload = payload || {};

  var name = cleanStr(payload.name, 40);
  var nameEn = cleanStr(payload.name_en, 60);
  var community = cleanStr(payload.community, 20);
  var groupName = cleanStr(payload.group_name, 60);
  var serviceStart = cleanStr(payload.service_start, 10);
  if (!name) throw new Error('이름을 입력해 주세요.');
  if (!nameEn) throw new Error('영어 이름을 입력해 주세요.');
  if (COMMUNITIES.indexOf(community) < 0) throw new Error('공동체를 선택해 주세요.');
  if (!/^\d{4}(-\d{2})?$/.test(serviceStart)) throw new Error('섬김 시작 연도를 선택해 주세요.');

  var roleExtra = '';
  if (Array.isArray(payload.role_extra)) {
    roleExtra = payload.role_extra.map(function (x) { return cleanStr(x, 10); })
      .filter(function (x) { return x === '연합순장' || x === '총무'; }).join(',');
  }
  // 지금 섬김 상태 (필수, 폼의 분기점)
  var servingStatus = cleanStr(payload.serving_status, 10);
  if (SERVING_STATUSES.indexOf(servingStatus) < 0) throw new Error('지금 섬김 상태를 선택해 주세요.');
  var onLeave = (servingStatus === '휴직 중');
  // 순 이름은 활동 중일 때만 필수다. 휴직 중인 순장은 지금 맡은 순이 없을 수 있다 (2026-11-14 개정).
  if (!onLeave && !groupName) throw new Error('순 이름을 입력해 주세요.');

  // 전화번호 (필수, 사역원 연락용)
  var phone = cleanStr(payload.phone, 30);
  if (!phone) throw new Error('전화번호를 입력해 주세요. (사역원 연락용으로만 쓰며 공개하지 않습니다)');

  // 정기 순모임: 활동 중일 때만 해당하고 요일·시간·주기는 필수. 휴직 중이면 받지 않는다.
  var meetingDay = '', meetingTime = '', meetingCycle = '', pattern = '';
  if (!onLeave) {
    meetingDay = cleanStr(payload.meeting_day, 10);
    meetingTime = cleanStr(payload.meeting_time, 10);
    meetingCycle = cleanStr(payload.meeting_cycle, 10);
    if (!meetingDay || !meetingTime || !meetingCycle) {
      throw new Error('정기 순모임 요일·시작 시간·주기를 선택해 주세요.');
    }
    if (!/^\d{1,2}:(00|30)$/.test(meetingTime)) {
      throw new Error('모임 시작 시간은 30분 단위로 선택해 주세요.');
    }
    if (payload.meeting_pattern && typeof payload.meeting_pattern === 'object') {
      var cleanPattern = {};
      Object.keys(payload.meeting_pattern).forEach(function (k) {
        var v = cleanStr(payload.meeting_pattern[k], 10);
        if (/^[1-5]$/.test(k) && ['집', '교회', '순회', '온라인'].indexOf(v) >= 0) cleanPattern[k] = v;
      });
      if (Object.keys(cleanPattern).length) pattern = JSON.stringify(cleanPattern);
    }
  }

  // 제자훈련 이수 상태 (필수 3지선다, 수료 연도는 선택)
  var trainingStatus = cleanStr(payload.training_status, 10);
  if (['수료', '수강 중', '아직 안 받음'].indexOf(trainingStatus) < 0) {
    throw new Error('제자훈련 이수 상태를 선택해 주세요.');
  }

  // 돌봄 자기 신고 (선택): 부담 평가는 활동 중일 때만, 도움 영역은 공통
  var careBurden = onLeave ? '' : cleanStr(payload.care_burden, 10);
  if (CARE_BURDENS.indexOf(careBurden) < 0) careBurden = '';
  var careHelp = '';
  if (Array.isArray(payload.care_help)) {
    careHelp = payload.care_help.map(function (x) { return cleanStr(x, 20); })
      .filter(function (x) { return CARE_HELP_AREAS.indexOf(x) >= 0; }).join(',');
  }

  // 쉬었던 기간 게이트 (필수 예/아니오). 종료는 '진행 중'도 허용한다.
  var breaksGate = cleanStr(payload.breaks_gate, 5);
  if (['yes', 'no'].indexOf(breaksGate) < 0) throw new Error('쉬었던 기간이 있는지 선택해 주세요.');
  var breaksIn = [];
  if (breaksGate === 'yes' && Array.isArray(payload.breaks)) {
    payload.breaks.slice(0, 10).forEach(function (b) {
      var s = cleanStr(b && b.start_ym, 10), en = cleanStr(b && b.end_ym, 10);
      if (/^\d{4}-\d{2}$/.test(s) && (/^\d{4}-\d{2}$/.test(en) || en === '진행 중')) {
        breaksIn.push({ start_ym: s, end_ym: en });
      }
    });
    if (!breaksIn.length) throw new Error('쉬었던 기간의 시작 연월을 입력해 주세요.');
  }

  // 휴직 블록 (휴직 중일 때만): 시작 연월과 복귀 예정 구분은 필수, 나머지는 선택
  var leaveStart = '', returnPlan = '', returnYm = '', contactOk = '';
  if (onLeave) {
    leaveStart = cleanStr(payload.leave_start_ym, 10);
    if (!/^\d{4}-\d{2}$/.test(leaveStart)) throw new Error('쉬기 시작한 연·월을 선택해 주세요.');
    returnPlan = cleanStr(payload.return_plan, 10);
    if (['있음', '미정'].indexOf(returnPlan) < 0) throw new Error('복귀 예정이 있는지 선택해 주세요.');
    returnYm = (returnPlan === '있음') ? cleanStr(payload.return_ym, 10) : '';
    if (returnYm && !/^\d{4}-\d{2}$/.test(returnYm)) returnYm = '';
    // (2026-11-14 개정) 안부 연락 질문은 폼에서 뺐다. contact_ok 컬럼은 기존 기록용으로만 남기고 새로 받지 않는다.
  }

  return {
    name: name, nameEn: nameEn, community: community, groupName: groupName, roleExtra: roleExtra,
    serviceStart: serviceStart, servingStatus: servingStatus, onLeave: onLeave,
    phone: phone, meetingDay: meetingDay, meetingTime: meetingTime, meetingCycle: meetingCycle,
    pattern: pattern, trainingStatus: trainingStatus,
    trainingYear: (trainingStatus === '수료') ? cleanStr(payload.training_year, 6) : '',
    careBurden: careBurden, careHelp: careHelp, breaksIn: breaksIn,
    leaveStart: leaveStart, returnPlan: returnPlan, returnYm: returnYm, contactOk: contactOk
  };
}

function saveSignup_(email, payload, silent) {
  var v = validateSignupPayload_(payload);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = getOrCreateSheet();
    var existing = findMemberByEmail(ss, email);
    if (existing && existing.status === 'approved') return { ok: false, reason: 'already' };
    if (existing && existing.status === 'pending') return { ok: false, reason: 'pending' };

    var now = nowStr();
    var fields = {
      email: email, name: v.name, name_en: v.nameEn, community: v.community, group_name: v.groupName,
      role: 'leader', role_extra: v.roleExtra, service_start: v.serviceStart,
      phone: v.phone,
      meeting_day: v.meetingDay, meeting_time: v.meetingTime, meeting_cycle: v.meetingCycle,
      meeting_pattern: v.pattern,
      training_status: v.trainingStatus,
      training_year: v.trainingYear,
      status: 'pending', created_at: now, approved_at: '', approved_by: '',
      serving_status: v.servingStatus, return_plan: v.returnPlan, return_ym: v.returnYm,
      contact_ok: v.contactOk, care_burden: v.careBurden, care_help: v.careHelp
    };
    var memberId;
    if (existing) { // rejected였던 행은 재신청으로 갱신
      memberId = existing.id;
      updateMemberById(ss, memberId, fields);
      deleteBreaksForMember(ss, memberId);
    } else {
      memberId = Utilities.getUuid();
      fields.id = memberId;
      appendRowObj(ss, 'members', fields);
    }
    var allBreaks = v.breaksIn.slice();
    if (v.onLeave) {
      var alreadyOpen = allBreaks.some(function (b) { return b.end_ym === '진행 중'; });
      if (!alreadyOpen) allBreaks.push({ start_ym: v.leaveStart, end_ym: '진행 중' });
    }
    allBreaks.forEach(function (b) {
      appendRowObj(ss, 'breaks', { id: Utilities.getUuid(), member_id: memberId, start_ym: b.start_ym, end_ym: b.end_ym });
    });

    if (!silent) notifyAdminsOfSignup(ss, v.name, v.community);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** 승인 대기 목록 (관리자만) */
function getPendingList() {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  assertAdmin(ss, email);
  return readRows(ss, 'members')
    .filter(function (m) { return m.status === 'pending'; })
    .map(function (m) {
      return { id: m.id, name: m.name, name_en: m.name_en || '', email: m.email, community: m.community,
               group_name: m.group_name, role_extra: m.role_extra,
               service_start: m.service_start, created_at: m.created_at,
               serving_status: m.serving_status || '', return_plan: m.return_plan || '' };
    });
}

/** 승인/반려 처리 (관리자만). decision: 'approve'|'reject', role: leader|pastor|admin */
function decideSignup(memberId, decision, role) {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  assertAdmin(ss, email);
  var member = findMemberById(ss, memberId);
  if (!member) throw new Error('신청을 찾을 수 없습니다.');
  if (member.status !== 'pending') throw new Error('이미 처리된 신청입니다.');
  applyDecision_(ss, memberId, decision, role, email, false);
  return { ok: true };
}

/** 승인/반려 적용 본체 (잠금 안에서 상태를 다시 확인한다).
 *  silent=true면 결과 메일을 보내지 않는다 (셀프테스트용). */
function applyDecision_(ss, memberId, decision, role, approverEmail, silent) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var member = findMemberById(ss, memberId);
    if (!member) throw new Error('신청을 찾을 수 없습니다.');
    if (member.status !== 'pending') throw new Error('이미 처리된 신청입니다.');
    if (decision === 'approve') {
      var r = (['leader', 'pastor', 'admin'].indexOf(role) >= 0) ? role : 'leader';
      updateMemberById(ss, memberId, { status: 'approved', role: r, approved_at: nowStr(), approved_by: approverEmail });
      if (!silent) sendResultMail(member.email, member.name, true);
    } else if (decision === 'reject') {
      updateMemberById(ss, memberId, { status: 'rejected', approved_at: nowStr(), approved_by: approverEmail });
      if (!silent) sendResultMail(member.email, member.name, false);
    } else {
      throw new Error('잘못된 처리 값입니다.');
    }
  } finally {
    lock.releaseLock();
  }
}

/* ================= 시트 층 ================= */

function getOrCreateSheet() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(SHEET_PROP_KEY);
  var ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
  }
  if (!ss) {
    var folder = DriveApp.getFolderById(SHEET_FOLDER_ID);
    var files = folder.getFilesByName(SHEET_NAME);
    if (files.hasNext()) {
      ss = SpreadsheetApp.open(files.next());
    } else {
      ss = SpreadsheetApp.create(SHEET_NAME);
      try { DriveApp.getFileById(ss.getId()).moveTo(folder); } catch (e2) { /* 루트에 남아도 동작은 함 */ }
    }
    props.setProperty(SHEET_PROP_KEY, ss.getId());
  }
  initTabs(ss);
  return ss;
}

function initTabs(ss) {
  Object.keys(TAB_SPECS).forEach(function (tab) {
    var sh = ss.getSheetByName(tab);
    if (!sh) sh = ss.insertSheet(tab);
    if (sh.getLastRow() === 0) sh.appendRow(TAB_SPECS[tab]);
    ensureTabHeaders_(ss, tab);
  });
  // 스프레드시트 생성 시 기본 시트가 비어 있으면 제거
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var nm = sheets[i].getName();
    if (!TAB_SPECS[nm] && sheets[i].getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sheets[i]);
    }
  }
}

/* TAB_SPECS에 나중에 추가된 열을 실제 시트 헤더 행 끝에도 붙인다.
   기존 열 위치는 그대로라 기존 행이 깨지지 않고, 새 열만 끝에 생긴다. */
function ensureTabHeaders_(ss, tab) {
  var sh = ss.getSheetByName(tab);
  if (!sh || sh.getLastRow() === 0) return;
  var spec = TAB_SPECS[tab];
  var width = Math.max(spec.length, sh.getLastColumn());
  var row = sh.getRange(1, 1, 1, width).getValues()[0]
    .map(function (v) { return String(v || ''); });
  var present = {}, lastNamed = 0;
  row.forEach(function (h, i) { if (h) { present[h] = true; lastNamed = i + 1; } });
  var col = lastNamed;
  spec.forEach(function (h) {
    if (!present[h]) { col++; sh.getRange(1, col).setValue(h); present[h] = true; }
  });
}

function getHeaders(ss, tab) {
  var sh = ss.getSheetByName(tab);
  return sh.getRange(1, 1, 1, TAB_SPECS[tab].length).getValues()[0].map(String);
}

function cellToStr(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, 'America/New_York', 'yyyy-MM-dd HH:mm');
  }
  return String(v);
}

function readRows(ss, tab) {
  var sh = ss.getSheetByName(tab);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var head = getHeaders(ss, tab);
  var vals = sh.getRange(2, 1, last - 1, head.length).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var obj = { _row: i + 2 };
    for (var j = 0; j < head.length; j++) obj[head[j]] = cellToStr(vals[i][j]);
    out.push(obj);
  }
  return out;
}

function appendRowObj(ss, tab, obj) {
  var sh = ss.getSheetByName(tab);
  var head = getHeaders(ss, tab);
  sh.appendRow(head.map(function (h) { return obj[h] !== undefined ? obj[h] : ''; }));
}

function updateRowById(ss, tab, id, fields) {
  var sh = ss.getSheetByName(tab);
  var head = getHeaders(ss, tab);
  var idCol = head.indexOf('id') + 1;
  var last = sh.getLastRow();
  if (last < 2) return false;
  var ids = sh.getRange(2, idCol, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      var rowIdx = i + 2;
      Object.keys(fields).forEach(function (k) {
        var c = head.indexOf(k);
        if (c >= 0) sh.getRange(rowIdx, c + 1).setValue(fields[k]);
      });
      return true;
    }
  }
  return false;
}

function updateMemberById(ss, memberId, fields) { return updateRowById(ss, 'members', memberId, fields); }

function deleteBreaksForMember(ss, memberId) {
  var sh = ss.getSheetByName('breaks');
  var rows = readRows(ss, 'breaks');
  for (var i = rows.length - 1; i >= 0; i--) {
    if (rows[i].member_id === memberId) sh.deleteRow(rows[i]._row);
  }
}

function findMemberByEmail(ss, email) {
  var target = String(email || '').toLowerCase();
  var rows = readRows(ss, 'members');
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].email).toLowerCase() === target) return rows[i];
  }
  return null;
}

function findMemberById(ss, id) {
  var rows = readRows(ss, 'members');
  for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
  return null;
}

/** 소유자는 members에 approved/admin 행을 시드하고 항상 관리자로 취급 */
function ensureOwnerSeed(ss, member) {
  if (!member) {
    member = {
      id: Utilities.getUuid(), email: OWNER_EMAIL, name: '마영민', community: '훈련부',
      group_name: '', role: 'admin', role_extra: '', service_start: '', phone: '',
      meeting_day: '', meeting_time: '', meeting_cycle: '', meeting_pattern: '',
      training_status: '', training_year: '', status: 'approved',
      created_at: nowStr(), approved_at: nowStr(), approved_by: 'system'
    };
    appendRowObj(ss, 'members', member);
  }
  if (member.role !== 'admin' || member.status !== 'approved') {
    updateMemberById(ss, member.id, { role: 'admin', status: 'approved' });
    member.role = 'admin'; member.status = 'approved';
  }
  // 소유자 행은 온보딩(가입 폼) 도입 전에 시드돼 순 이름·섬김 시작이 비어 있다.
  // 앱 순장 홈에 표시되는 본인 값(예쁨순 · 임명 2021)으로 빈 칸만 채워
  // 홈 표시와 본인 정보 수정 화면의 prefill이 어긋나지 않게 한다.
  // 본인이 나중에 수정한 값은 절대 덮지 않는다 (빈 칸일 때만 1회성으로 채움).
  var backfill = {};
  if (!member.group_name) backfill.group_name = '예쁨';
  if (!member.service_start) backfill.service_start = '2021';
  if (Object.keys(backfill).length) {
    updateMemberById(ss, member.id, backfill);
    Object.keys(backfill).forEach(function (k) { member[k] = backfill[k]; });
  }
  return member;
}

/** 목양사역원 소속 관리자 명단 (2026-11-06 사용자 제공).
 *  members에 없는 이메일만 approved/admin 행으로 1회성 시드한다 (멱등).
 *  소유자 마영민은 ensureOwnerSeed가 따로 시드하므로 이 명단에서 제외한다.
 *  개인 Gmail을 쓰는 관리자 1명(김요섭)의 주소는 저장소에 적지 않고 스크립트
 *  속성 EXTRA_ADMIN_EMAIL에서 읽는다 (속성이 없으면 그 항목은 건너뛴다).
 *  그 주소는 doGet의 kcpc.org 도메인 판정이 먼저라 현재 게이트에서는 안내
 *  화면을 본다 (도메인 판정은 불변). */
var EXTRA_ADMIN_EMAIL = PropertiesService.getScriptProperties().getProperty('EXTRA_ADMIN_EMAIL') || '';
var MINISTRY_ADMINS = [
  { email: 'william.park@kcpc.org', name: '박병언', role_extra: '사역원장' },
  { email: 'myunghoon.bae@kcpc.org', name: '배명훈', role_extra: '담당교역자' },
  { email: 'jaysunglee@kcpc.org', name: '이재성', role_extra: '' },
  { email: 'heedoo.moon@kcpc.org', name: '문희두', role_extra: '' },
  { email: 'minkyu.song@kcpc.org', name: '송민규', role_extra: '' },
  { email: 'jonghoon.kim@kcpc.org', name: '김종훈', role_extra: '' },
  { email: EXTRA_ADMIN_EMAIL, name: '김요섭', role_extra: '' },
  { email: 'jongwoo.park@kcpc.org', name: '박종우', role_extra: '' },
  { email: 'taejun.yun@kcpc.org', name: '', role_extra: '' },
  { email: 'austin.park@kcpc.org', name: '', role_extra: '' }
];

function seedMinistryAdmins(ss) {
  var have = {};
  readRows(ss, 'members').forEach(function (m) {
    if (m.email) have[String(m.email).toLowerCase()] = true;
  });
  var stamp = nowStr();
  MINISTRY_ADMINS.forEach(function (a) {
    if (!a.email) return;
    var key = a.email.toLowerCase();
    if (have[key]) return;
    appendRowObj(ss, 'members', {
      id: Utilities.getUuid(), email: a.email, name: a.name, community: '',
      group_name: '', role: 'admin', role_extra: a.role_extra, service_start: '',
      phone: '', meeting_day: '', meeting_time: '', meeting_cycle: '',
      meeting_pattern: '', training_status: '', training_year: '',
      status: 'approved', created_at: stamp, approved_at: stamp,
      approved_by: OWNER_EMAIL
    });
    have[key] = true;
  });
}

/** 파일럿 참여자 사전 등록 (2026-11-08 준비).
 *  참여자가 확정되면 아래 명단에 { email, name, community, group_name, role }을
 *  채워 배포하면, 앱이 열릴 때 멱등하게 approved 행을 심는다 (기존 seed 패턴).
 *  role 기본값은 'leader'. 명단이 비어 있으면 아무 일도 하지 않는다.
 *  사전 등록만으로 가입이 끝나는 것은 아니며, 본인이 처음 로그인하면 곧바로
 *  역할 화면이 열린다. 명단에 없는 참여자는 자기 가입 폼 경로를 그대로 쓴다. */
var PILOT_PARTICIPANTS = [
  // { email: 'name@kcpc.org', name: '이름', community: '훈련부', group_name: '', role: 'leader' }
];

function seedPilotParticipants(ss) {
  if (!PILOT_PARTICIPANTS.length) return;
  var have = {};
  readRows(ss, 'members').forEach(function (m) {
    if (m.email) have[String(m.email).toLowerCase()] = true;
  });
  var stamp = nowStr();
  PILOT_PARTICIPANTS.forEach(function (p) {
    if (!p || !p.email) return;
    var key = String(p.email).toLowerCase();
    if (have[key]) return;
    var role = (['leader', 'pastor', 'admin'].indexOf(p.role) >= 0) ? p.role : 'leader';
    appendRowObj(ss, 'members', {
      id: Utilities.getUuid(), email: p.email, name: p.name || '', community: p.community || '',
      group_name: p.group_name || '', role: role, role_extra: p.role_extra || '',
      service_start: '', phone: '', meeting_day: '', meeting_time: '', meeting_cycle: '',
      meeting_pattern: '', training_status: '', training_year: '',
      status: 'approved', created_at: stamp, approved_at: stamp, approved_by: OWNER_EMAIL,
      serving_status: '', return_plan: '', return_ym: '', contact_ok: '',
      care_burden: '', care_help: ''
    });
    have[key] = true;
  });
}

/* ---------- 본인 정보 수정 (온보딩 제출 내용 셀프 수정) ----------
   순장 본인이 제출 내용을 고친다. 검증은 가입과 같은 validateSignupPayload_를 쓰므로
   상태(활동/휴직) 전환에도 온보딩과 같은 분기 규칙이 적용된다.
   공동체·역할(겸임) 변경은 본인 확정으로 끝내지 않고 pending_change에 보관해
   관리자 재승인을 받는다 (PLAN 원칙). 재승인 대기 중에는 기존 공동체·역할 화면이 유지된다.
   모든 수정은 members/breaks에 즉시 반영하고 updated_at에 수정 시각을 남긴다. */
function getMyProfile() {
  var email = getSessionEmail();
  if (!email) throw new Error('로그인이 필요합니다.');
  var ss = getOrCreateSheet();
  var m = findMemberByEmail(ss, email);
  if (!m || m.status !== 'approved') throw new Error('승인된 회원만 본인 정보를 수정할 수 있습니다.');
  return {
    name: m.name || '', name_en: m.name_en || '', community: m.community || '', group_name: m.group_name || '',
    role_extra: m.role_extra || '', service_start: m.service_start || '',
    serving_status: m.serving_status || '', phone: m.phone || '',
    meeting_day: m.meeting_day || '', meeting_time: m.meeting_time || '', meeting_cycle: m.meeting_cycle || '',
    meeting_pattern: m.meeting_pattern || '',
    training_status: m.training_status || '', training_year: m.training_year || '',
    care_burden: m.care_burden || '', care_help: m.care_help || '',
    return_plan: m.return_plan || '', return_ym: m.return_ym || '', contact_ok: m.contact_ok || '',
    pending_change: m.pending_change || '',
    breaks: readRows(ss, 'breaks').filter(function (b) { return b.member_id === m.id; })
      .map(function (b) { return { start_ym: b.start_ym || '', end_ym: b.end_ym || '' }; })
  };
}

function updateMyProfile(payload) {
  var email = getSessionEmail();
  if (!email) throw new Error('로그인이 필요합니다.');
  return updateProfileForEmail_(email, payload);
}

function updateProfileForEmail_(email, payload) {
  var v = validateSignupPayload_(payload);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = getOrCreateSheet();
    var m = findMemberByEmail(ss, email);
    if (!m) throw new Error('회원 정보를 찾을 수 없습니다.');
    if (m.status !== 'approved') throw new Error('승인된 회원만 본인 정보를 수정할 수 있습니다.');

    var commChanged = (v.community !== (m.community || ''));
    var roleChanged = (v.roleExtra !== (m.role_extra || ''));
    var fields = {
      name: v.name, name_en: v.nameEn, phone: v.phone,
      meeting_day: v.meetingDay, meeting_time: v.meetingTime, meeting_cycle: v.meetingCycle,
      meeting_pattern: v.pattern,
      training_status: v.trainingStatus, training_year: v.trainingYear,
      service_start: v.serviceStart, serving_status: v.servingStatus,
      return_plan: v.returnPlan, return_ym: v.returnYm, contact_ok: v.contactOk,
      care_burden: v.careBurden, care_help: v.careHelp,
      updated_at: nowStr()
    };
    var requested = null;
    if (commChanged || roleChanged) {
      requested = { requested_at: nowStr() };
      if (commChanged) { requested.community = v.community; requested.group_name = v.groupName; }
      if (roleChanged) { requested.role_extra = v.roleExtra; }
      fields.pending_change = JSON.stringify(requested);
    } else {
      // 휴직 중 수정에서 순 이름을 비워 보내면 기존 기록은 지우지 않는다 (폼이 휴직자에게 순 이름을 묻지 않으므로).
      if (!(v.onLeave && !v.groupName)) fields.group_name = v.groupName;
      fields.role_extra = v.roleExtra;
      fields.pending_change = ''; // 현재 값과 같아졌으면 대기 중이던 변경 요청은 함께 취소된다
    }
    updateMemberById(ss, m.id, fields);

    deleteBreaksForMember(ss, m.id);
    var allBreaks = v.breaksIn.slice();
    if (v.onLeave) {
      var alreadyOpen = allBreaks.some(function (b) { return b.end_ym === '진행 중'; });
      if (!alreadyOpen) allBreaks.push({ start_ym: v.leaveStart, end_ym: '진행 중' });
    }
    allBreaks.forEach(function (b) {
      appendRowObj(ss, 'breaks', { id: Utilities.getUuid(), member_id: m.id, start_ym: b.start_ym, end_ym: b.end_ym });
    });
    return { ok: true, reapproval: !!requested };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- 공동체·역할 변경 재승인 (관리자) ---------- */
function getChangeRequests() {
  var email = getSessionEmail();
  if (!email) throw new Error('로그인이 필요합니다.');
  var ss = getOrCreateSheet();
  var me = findMemberByEmail(ss, email);
  if (!me || me.role !== 'admin') throw new Error('관리자만 볼 수 있습니다.');
  var out = [];
  readRows(ss, 'members').forEach(function (r) {
    if (!r.pending_change) return;
    var ch = null;
    try { ch = JSON.parse(r.pending_change); } catch (e) { ch = null; }
    if (!ch) return;
    out.push({
      id: r.id, name: r.name || '', email: r.email || '',
      community: r.community || '', group_name: r.group_name || '', role_extra: r.role_extra || '',
      change: ch
    });
  });
  return out;
}

function decideChange(memberId, approve) {
  var email = getSessionEmail();
  if (!email) throw new Error('로그인이 필요합니다.');
  var ss = getOrCreateSheet();
  var me = findMemberByEmail(ss, email);
  if (!me || me.role !== 'admin') throw new Error('관리자만 처리할 수 있습니다.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    applyChange_(ss, memberId, !!approve);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function applyChange_(ss, memberId, approve) {
  var m = findMemberById(ss, memberId);
  if (!m || !m.pending_change) throw new Error('대기 중인 변경 요청이 없습니다.');
  var ch = null;
  try { ch = JSON.parse(m.pending_change); } catch (e) { ch = null; }
  if (!ch) throw new Error('변경 요청을 읽을 수 없습니다.');
  var fields = { pending_change: '', updated_at: nowStr() };
  if (approve) {
    if (ch.community) {
      fields.community = ch.community;
      if (ch.group_name) fields.group_name = ch.group_name;
    }
    if (typeof ch.role_extra === 'string') fields.role_extra = ch.role_extra;
  }
  updateMemberById(ss, memberId, fields);
}

/* ---------- 사역원 뷰 카드 확장안 (2026-11-08 구현) ----------
 * 휴직 현황판·복귀 챙김·장기 휴직 안부·이번 달 챙길 분들·장소/시간대 분포의 원본.
 * 관리자만 호출할 수 있고, 승인된 회원 행과 그 breaks만 돌려준다.
 * 집계·표시는 클라이언트(gateclient)가 맡는다. 휴직 사유는 애초에 수집하지 않는다. */
function getMinistryInsights() {
  var email = getSessionEmail();
  if (!email) throw new Error('로그인이 필요합니다.');
  var ss = getOrCreateSheet();
  var me = findMemberByEmail(ss, email);
  if (!me || me.role !== 'admin') throw new Error('관리자만 볼 수 있습니다.');

  var breaksByMember = {};
  readRows(ss, 'breaks').forEach(function (b) {
    if (!b.member_id) return;
    if (!breaksByMember[b.member_id]) breaksByMember[b.member_id] = [];
    breaksByMember[b.member_id].push({ start_ym: b.start_ym || '', end_ym: b.end_ym || '' });
  });

  var members = [];
  readRows(ss, 'members').forEach(function (m) {
    if (m.status !== 'approved') return;
    members.push({
      id: m.id, name: m.name || '', community: m.community || '', group_name: m.group_name || '',
      role: m.role || '', role_extra: m.role_extra || '',
      service_start: m.service_start || '',
      serving_status: m.serving_status || '',
      return_plan: m.return_plan || '', return_ym: m.return_ym || '',
      contact_ok: m.contact_ok || '',
      meeting_day: m.meeting_day || '', meeting_time: m.meeting_time || '',
      meeting_cycle: m.meeting_cycle || '', meeting_pattern: m.meeting_pattern || '',
      training_status: m.training_status || '',
      breaks: breaksByMember[m.id] || []
    });
  });
  return { members: members, serverMonth: Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM') };
}

/** 온보딩 개편 셀프테스트 (편집기에서 소유자가 1회 실행).
 *  테스트 이메일 2건으로 활동/휴직 두 경로의 실제 저장 → 승인까지 통과시킨 뒤
 *  테스트 행과 그 breaks를 전부 지우고, 각 단계 확인 결과를 로그로 남긴다.
 *  관리자 알림·결과 메일은 보내지 않는다 (silent). */
function testOnboardingFlow() {
  var ss = getOrCreateSheet();
  var T1 = 'uat-test-active@kcpc.org', T2 = 'uat-test-leave@kcpc.org';
  var log = [];
  function cleanup(email) {
    var m = findMemberByEmail(ss, email);
    if (m) { deleteBreaksForMember(ss, m.id); deleteRowByIdValue(ss, 'members', m.id); }
  }
  cleanup(T1); cleanup(T2);
  try {
    var r1 = saveSignup_(T1, {
      name: '테스트활동', name_en: 'Test Active', community: '훈련부', group_name: '테스트순', role_extra: ['총무'],
      service_start: '2020-03', serving_status: '활동 중', phone: '703-555-0101',
      meeting_day: '금', meeting_time: '19:30', meeting_cycle: '매주',
      meeting_pattern: { '1': '교회', '2': '온라인' },
      training_status: '수료', training_year: '2021',
      care_burden: '보통', care_help: ['기도 지원'],
      breaks_gate: 'yes', breaks: [{ start_ym: '2022-01', end_ym: '2022-06' }]
    }, true);
    log.push('active signup: ' + JSON.stringify(r1));
    var m1 = findMemberByEmail(ss, T1);
    log.push('active row: status=' + m1.status + ' serving=' + m1.serving_status +
             ' phone=' + m1.phone + ' name_en=' + (m1.name_en || '') + ' meeting=' + m1.meeting_day + ' ' + m1.meeting_time + ' ' + m1.meeting_cycle +
             ' training=' + m1.training_status + '/' + m1.training_year +
             ' care=' + m1.care_burden + '/' + m1.care_help);
    if (!m1.name_en) throw new Error('영어 이름이 저장되지 않았습니다.');
    var b1 = readRows(ss, 'breaks').filter(function (b) { return b.member_id === m1.id; });
    log.push('active breaks: ' + b1.length + ' (' +
             b1.map(function (b) { return b.start_ym + '~' + b.end_ym; }).join(', ') + ')');
    applyDecision_(ss, m1.id, 'approve', 'leader', OWNER_EMAIL, true);
    var m1b = findMemberById(ss, m1.id);
    log.push('active after approve: status=' + m1b.status + ' role=' + m1b.role + ' by=' + m1b.approved_by);

    var r2 = saveSignup_(T2, {
      name: '테스트휴직', name_en: 'Test Leave', community: '8B', group_name: '', role_extra: [],
      service_start: '2019', serving_status: '휴직 중', phone: '703-555-0102',
      training_status: '아직 안 받음', care_help: ['멘토 연결'],
      breaks_gate: 'no', breaks: [],
      leave_start_ym: '2026-09', return_plan: '있음', return_ym: '2027-03'
    }, true);
    log.push('leave signup: ' + JSON.stringify(r2));
    var m2 = findMemberByEmail(ss, T2);
    log.push('leave row: status=' + m2.status + ' serving=' + m2.serving_status +
             ' return=' + m2.return_plan + '/' + m2.return_ym + ' group=[' + (m2.group_name || '') + '] name_en=' + (m2.name_en || '') +
             ' meeting_day=[' + m2.meeting_day + '] burden=[' + m2.care_burden + '] help=' + m2.care_help);
    var b2 = readRows(ss, 'breaks').filter(function (b) { return b.member_id === m2.id; });
    log.push('leave breaks: ' + b2.length + ' (' +
             b2.map(function (b) { return b.start_ym + '~' + b.end_ym; }).join(', ') + ')');
    /* 3) 본인 정보 수정: 전화 변경 + 활동→휴직 전환 + 공동체 변경 재승인 */
    var editRes = updateProfileForEmail_(T1, {
      name: '테스트활동', name_en: 'Test Active', community: '8B', group_name: '테스트순8B', role_extra: ['총무'],
      service_start: '2020-03', serving_status: '휴직 중', phone: '010-9999-8888',
      training_status: '수료', training_year: '2021', care_help: ['멘토 연결'],
      breaks_gate: 'no', breaks: [],
      leave_start_ym: '2026-11', return_plan: '미정'
    });
    var m1c = findMemberById(ss, m1.id);
    log.push('edit: reapproval=' + editRes.reapproval + ' community(유지)=' + m1c.community +
             ' pending=' + (m1c.pending_change ? 'yes' : 'no') +
             ' phone=' + m1c.phone + ' serving=' + m1c.serving_status +
             ' meeting_day=[' + m1c.meeting_day + '] updated_at=' + (m1c.updated_at ? 'set' : 'EMPTY'));
    if (m1c.community !== '훈련부' || !m1c.pending_change) throw new Error('공동체 변경이 재승인 대기로 가지 않았습니다.');
    applyChange_(ss, m1.id, true);
    var m1d = findMemberById(ss, m1.id);
    log.push('change approved: community=' + m1d.community + ' group=' + m1d.group_name +
             ' pending=' + (m1d.pending_change ? 'REMAINS(FAIL)' : 'cleared'));
    if (m1d.community !== '8B') throw new Error('재승인 후에도 공동체가 바뀌지 않았습니다.');
  } finally {
    cleanup(T1); cleanup(T2);
    log.push('cleanup: active=' + (findMemberByEmail(ss, T1) ? 'REMAINS(FAIL)' : 'gone') +
             ' leave=' + (findMemberByEmail(ss, T2) ? 'REMAINS(FAIL)' : 'gone'));
  }
  Logger.log(log.join('\n'));
  return log.join('\n');
}

/** 담당자 미리보기의 대표 순장: 그 공동체의 총무 겸임 순장 우선, 없으면 첫 승인 순장 */
function findRepLeader(ss, community) {
  if (!community) return null;
  var leaders = readRows(ss, 'members').filter(function (m) {
    return m.status === 'approved' && m.role === 'leader' && m.community === community;
  });
  if (!leaders.length) return null;
  var rep = null;
  for (var i = 0; i < leaders.length; i++) {
    if (String(leaders[i].role_extra).indexOf('총무') >= 0) { rep = leaders[i]; break; }
  }
  if (!rep) rep = leaders[0];
  return { name: rep.name, community: rep.community, group_name: rep.group_name };
}

function adminEmails(ss) {
  var set = {};
  set[OWNER_EMAIL] = true;
  readRows(ss, 'members').forEach(function (m) {
    if (m.role === 'admin' && m.status === 'approved' && m.email) set[String(m.email).toLowerCase()] = true;
  });
  return Object.keys(set);
}

function assertAdmin(ss, email) {
  if (email === OWNER_EMAIL) return;
  var m = findMemberByEmail(ss, email || '');
  if (!m || m.role !== 'admin' || m.status !== 'approved') throw new Error('관리자 권한이 필요합니다.');
}

/* ================= 메일 ================= */

function notifyAdminsOfSignup(ss, name, community) {
  var to = adminEmails(ss);
  if (!to.length) return;
  var url = ScriptApp.getService().getUrl();
  MailApp.sendEmail({
    to: to.join(','),
    subject: '[순장 서포트] 새 가입 신청이 접수되었습니다',
    body: '새 가입 신청이 접수되었습니다.\n\n신청자: ' + name + ' (' + community + ' 공동체)\n\n' +
          '대시보드의 목양사역원 뷰 "가입 승인" 카드에서 확인해 주세요.\n' + url + '\n'
  });
}

function sendResultMail(email, name, approved) {
  if (!email) return;
  var url = ScriptApp.getService().getUrl();
  if (approved) {
    MailApp.sendEmail({
      to: email,
      subject: '[순장 서포트] 가입이 승인되었습니다',
      body: name + '님, 순장 서포트 대시보드 가입이 승인되었습니다.\n' +
            '아래 주소로 접속하시면 바로 이용하실 수 있습니다.\n' + url + '\n'
    });
  } else {
    MailApp.sendEmail({
      to: email,
      subject: '[순장 서포트] 가입 신청 안내',
      body: name + '님, 보내주신 가입 신청이 이번에는 승인되지 않았습니다.\n' +
            '문의 사항은 목양사역원(soon@kcpc.org)으로 연락해 주세요.\n'
    });
  }
}

/* ================= 웰컴 메시지 (messages) ================= */

/** 이번 주의 week_key: 그 주 월요일 날짜 (America/New_York) */
function currentWeekKey() {
  var parts = Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd-u').split('-');
  var base = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]));
  base.setUTCDate(base.getUTCDate() - ((+parts[3]) - 1));
  return Utilities.formatDate(base, 'Etc/UTC', 'yyyy-MM-dd');
}

function assertApprovedMember(ss, email) {
  var m = findMemberByEmail(ss, email || '');
  if (!m || m.status !== 'approved') throw new Error('승인된 회원만 사용할 수 있습니다.');
  return m;
}

function findMessageRow(ss, weekKey, community) {
  var rows = readRows(ss, 'messages');
  for (var i = 0; i < rows.length; i++) {
    // appendRow는 '2026-11-02' 같은 날짜형 문자열을 Date 값으로 바꿔 저장할 수 있다.
    // 그 경우 readRows가 'yyyy-MM-dd HH:mm'으로 돌려주므로, 앞 10자(yyyy-MM-dd)로 비교한다.
    var wk = String(rows[i].week_key || '').slice(0, 10);
    if (wk === weekKey && rows[i].community === community) return rows[i];
  }
  return null;
}

function authorNameOf(ss, email) {
  var m = findMemberByEmail(ss, email || '');
  return m ? m.name : '';
}

/** 순장 홈 "오늘의 한 줄": 자기 공동체 이번 주 메시지 → 없으면 ALL 공용 → 없으면 빈 값(슬롯 숨김) */
function getWelcomeMessage(community) {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  var me = assertApprovedMember(ss, email);
  var comm = cleanStr(community, 20);
  if (COMMUNITIES.indexOf(comm) < 0) comm = me.community || '';
  var wk = currentWeekKey();
  var row = comm ? findMessageRow(ss, wk, comm) : null;
  if (row && row.content) {
    return { content: row.content, source: 'community', community: comm,
             author_name: authorNameOf(ss, row.author_email), week_key: wk };
  }
  var all = findMessageRow(ss, wk, 'ALL');
  if (all && all.content) {
    return { content: all.content, source: 'all', community: 'ALL',
             author_name: authorNameOf(ss, all.author_email), week_key: wk };
  }
  return { content: '', source: 'none', community: comm, author_name: '', week_key: wk };
}

/** 웰컴 작성 권한: 담당자(자기 공동체만) 또는 관리자(전 공동체 + ALL 공용) */
function assertWelcomeEditor(ss, email, community) {
  var me = assertApprovedMember(ss, email);
  var isAdminUser = (email === OWNER_EMAIL) || me.role === 'admin';
  if (!isAdminUser && me.role !== 'pastor') throw new Error('담당자 또는 관리자만 웰컴 메시지를 쓸 수 있습니다.');
  if (community === 'ALL') {
    if (!isAdminUser) throw new Error('공용 메시지는 관리자만 쓸 수 있습니다.');
  } else if (COMMUNITIES.indexOf(community) < 0) {
    throw new Error('공동체를 확인해 주세요.');
  } else if (!isAdminUser && me.community !== community) {
    throw new Error('본인 담당 공동체의 메시지만 쓸 수 있습니다.');
  }
  return me;
}

function getWelcomeForEdit(community) {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  var comm = cleanStr(community, 20);
  assertWelcomeEditor(ss, email, comm);
  var wk = currentWeekKey();
  var row = findMessageRow(ss, wk, comm);
  return { community: comm, week_key: wk,
           content: row ? row.content : '', updated_at: row ? row.updated_at : '' };
}

/** 이번 주·공동체 메시지 저장 (있으면 갱신). 내용을 비우면 삭제(지우기). */
function saveWelcomeMessage(content, community) {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  var comm = cleanStr(community, 20);
  assertWelcomeEditor(ss, email, comm);
  var text = cleanText(content, 500);
  var wk = currentWeekKey();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var row = findMessageRow(ss, wk, comm);
    if (!text) {
      if (row) deleteRowByIdValue(ss, 'messages', row.id);
      return { ok: true, cleared: true, week_key: wk, community: comm };
    }
    if (row) {
      updateRowById(ss, 'messages', row.id, { content: text, author_email: email, updated_at: nowStr() });
    } else {
      appendRowObj(ss, 'messages', { id: Utilities.getUuid(), week_key: wk, community: comm,
                                     author_email: email, content: text, updated_at: nowStr() });
    }
    return { ok: true, week_key: wk, community: comm };
  } finally {
    lock.releaseLock();
  }
}

function deleteRowByIdValue(ss, tab, id) {
  var sh = ss.getSheetByName(tab);
  var head = getHeaders(ss, tab);
  var idCol = head.indexOf('id') + 1;
  var last = sh.getLastRow();
  if (last < 2) return false;
  var ids = sh.getRange(2, idCol, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) { sh.deleteRow(i + 2); return true; }
  }
  return false;
}

/* ================= 쪽지 (notes) ================= */

/** 순장 → 관리자 쪽지 제출. 제출 즉시 관리자 전원에게 알림 메일 (전문 미포함). */
function submitNote(content) {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  var me = assertApprovedMember(ss, email);
  if (me.role !== 'leader' && me.role !== 'admin' && email !== OWNER_EMAIL) {
    throw new Error('쪽지는 순장만 보낼 수 있습니다.');
  }
  var text = cleanText(content, 2000);
  if (!text) throw new Error('쪽지 내용을 입력해 주세요.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    appendRowObj(ss, 'notes', { id: Utilities.getUuid(), from_email: email, content: text,
                                reply: '', reply_by: '', status: 'open',
                                created_at: nowStr(), replied_at: '' });
  } finally {
    lock.releaseLock();
  }
  notifyAdminsOfNote(ss, me.name);
  return { ok: true };
}

function notifyAdminsOfNote(ss, senderName) {
  var to = adminEmails(ss);
  if (!to.length) return;
  var url = ScriptApp.getService().getUrl();
  MailApp.sendEmail({
    to: to.join(','),
    subject: '[순장 서포트] 새 쪽지가 도착했습니다',
    body: senderName + '님의 쪽지가 도착했습니다.\n' +
          '내용은 개인정보 보호를 위해 메일에 싣지 않습니다. 대시보드의 목양사역원 뷰에서 확인해 주세요.\n' + url + '\n'
  });
}

/** 내가 보낸 쪽지와 답장 (본인만) */
function getMyNotes() {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  assertApprovedMember(ss, email);
  return readRows(ss, 'notes')
    .filter(function (n) { return String(n.from_email).toLowerCase() === email; })
    .map(function (n) {
      return { id: n.id, content: n.content, reply: n.reply, status: n.status,
               created_at: n.created_at, replied_at: n.replied_at,
               reply_by_name: n.reply_by ? authorNameOf(ss, n.reply_by) : '' };
    })
    .sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
}

/** 관리자 쪽지 목록 (미답장 우선, 최신순) */
function getNotesForAdmin() {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  assertAdmin(ss, email);
  var members = {};
  readRows(ss, 'members').forEach(function (m) { members[String(m.email).toLowerCase()] = m; });
  return readRows(ss, 'notes').map(function (n) {
    var sender = members[String(n.from_email).toLowerCase()] || {};
    return { id: n.id, from_email: n.from_email, from_name: sender.name || '',
             community: sender.community || '', group_name: sender.group_name || '',
             content: n.content, reply: n.reply, reply_by: n.reply_by, status: n.status,
             created_at: n.created_at, replied_at: n.replied_at };
  }).sort(function (a, b) {
    var ao = a.status === 'open' ? 0 : 1, bo = b.status === 'open' ? 0 : 1;
    if (ao !== bo) return ao - bo;
    return a.created_at < b.created_at ? 1 : -1;
  });
}

/** 관리자 답장: notes에 저장하고 동시에 보낸 순장 이메일로 발송 */
function replyNote(noteId, replyText) {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  assertAdmin(ss, email);
  var text = cleanText(replyText, 2000);
  if (!text) throw new Error('답장 내용을 입력해 주세요.');
  var target = null;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var rows = readRows(ss, 'notes');
    for (var i = 0; i < rows.length; i++) if (rows[i].id === noteId) { target = rows[i]; break; }
    if (!target) throw new Error('쪽지를 찾을 수 없습니다.');
    updateRowById(ss, 'notes', noteId, { reply: text, reply_by: email,
                                         status: 'answered', replied_at: nowStr() });
  } finally {
    lock.releaseLock();
  }
  sendNoteReplyMail(target.from_email, target.content, text);
  return { ok: true };
}

function sendNoteReplyMail(toEmail, origContent, replyText) {
  if (!toEmail) return;
  var url = ScriptApp.getService().getUrl();
  MailApp.sendEmail({
    to: toEmail,
    subject: '[순장 서포트] 보내신 쪽지에 답장이 도착했습니다',
    body: '목양사역원에 보내신 쪽지에 답장이 도착했습니다.\n\n' +
          '— 보내신 쪽지 —\n' + origContent + '\n\n' +
          '— 답장 —\n' + replyText + '\n\n' +
          '대시보드에서도 확인하실 수 있습니다.\n' + url + '\n'
  });
}

/* ================= 백업 (backup_log + 트리거) ================= */

var BACKUP_FOLDER_NAME = '백업';
var BACKUP_FOLDER_PROP_KEY = 'BACKUP_FOLDER_ID'; // 관리자 전용 백업 폴더 ID (Script Properties; 설정돼 있으면 그 폴더를 우선 사용, 없으면 홈 베이스 '백업' 폴더)
var BACKUP_HANDLER = 'scheduledBackup';

/** 매일 트리거 진입점: 바뀐 날만 복사 */
function scheduledBackup() { return runBackup(false); }

/**
 * 운영 시트 전체를 백업 폴더(BACKUP_FOLDER_ID 속성이 있으면 그 폴더, 없으면 홈 베이스의 '백업' 하위 폴더)에 날짜 이름으로 복사하고
 * backup_log에 기록한다. 실패하면 로그에 남기고 관리자 전원에게 메일 알림.
 * force=false면 마지막 성공 백업 이후 원본 수정이 없을 때 건너뜀.
 */
function runBackup(force) {
  var ss = null;
  try {
    ss = getOrCreateSheet();
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      var file = DriveApp.getFileById(ss.getId());
      var srcModified = file.getLastUpdated();
      var lastOk = lastSuccessfulBackup(ss);
      if (!force && lastOk && lastOk._backedDate &&
          srcModified.getTime() <= lastOk._backedDate.getTime() + 120000) {
        return { ok: true, skipped: true, reason: 'unchanged' };
      }
      var bf = null;
      var bfId = PropertiesService.getScriptProperties().getProperty(BACKUP_FOLDER_PROP_KEY);
      if (bfId) { try { bf = DriveApp.getFolderById(bfId); } catch (e) { bf = null; } }
      if (!bf) {
        var home = DriveApp.getFolderById(SHEET_FOLDER_ID);
        var subs = home.getFoldersByName(BACKUP_FOLDER_NAME);
        if (subs.hasNext()) bf = subs.next(); else bf = home.createFolder(BACKUP_FOLDER_NAME);
      }
      var stamp = Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd_HHmm');
      var copy = file.makeCopy(SHEET_NAME + ' 백업 ' + stamp, bf);
      var counts = {};
      Object.keys(TAB_SPECS).forEach(function (tab) {
        var sh = ss.getSheetByName(tab);
        counts[tab] = sh ? Math.max(0, sh.getLastRow() - 1) : 0;
      });
      var doneAt = nowStr();
      appendRowObj(ss, 'backup_log', {
        id: Utilities.getUuid(), backed_at: doneAt,
        tab_counts: JSON.stringify(counts),
        source_modified: isoStr(srcModified), copy_id: copy.getId()
      });
      return { ok: true, skipped: false, copy_id: copy.getId(), backed_at: doneAt };
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    var msg = String(err && err.message ? err.message : err);
    try {
      if (!ss) ss = getOrCreateSheet();
      appendRowObj(ss, 'backup_log', {
        id: Utilities.getUuid(), backed_at: nowStr(),
        tab_counts: 'FAILED: ' + msg.slice(0, 200), source_modified: '', copy_id: ''
      });
    } catch (e2) {}
    try {
      var to = ss ? adminEmails(ss) : [OWNER_EMAIL];
      if (to.length) {
        MailApp.sendEmail({
          to: to.join(','),
          subject: '[순장 서포트] 백업 실패 알림',
          body: '순장 서포트 파일럿 시트 백업이 실패했습니다.\n\n오류: ' + msg +
                '\n시각: ' + nowStr() + '\n\n백업 로그(backup_log 탭)에도 실패가 기록되었습니다.\n'
        });
      }
    } catch (e3) {}
    return { ok: false, error: msg };
  }
}

function lastBackupRow(ss) {
  var rows = readRows(ss, 'backup_log');
  return rows.length ? rows[rows.length - 1] : null;
}

function lastSuccessfulBackup(ss) {
  var rows = readRows(ss, 'backup_log');
  for (var i = rows.length - 1; i >= 0; i--) {
    if (rows[i].copy_id) {
      rows[i]._backedDate = parseLogTime(rows[i].backed_at);
      return rows[i];
    }
  }
  return null;
}

function backupTriggerActive() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === BACKUP_HANDLER) return true;
  }
  return false;
}

function getBackupStatus() {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  assertAdmin(ss, email);
  var last = lastBackupRow(ss);
  return { trigger_active: backupTriggerActive(),
           last_backed_at: last ? last.backed_at : '',
           last_result: last ? (last.copy_id ? 'success' : 'failed') : '' };
}

/** "백업 켜기": 실행한 관리자 계정 아래에 매일 1회 트리거 (중복 생성 방지) */
function enableBackup() {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  assertAdmin(ss, email);
  if (!backupTriggerActive()) {
    ScriptApp.newTrigger(BACKUP_HANDLER).timeBased().everyDays(1).atHour(3).create();
  }
  return getBackupStatus();
}

/** 관리자 수동 실행 (강제 복사) */
function runBackupNow() {
  var email = getSessionEmail();
  var ss = getOrCreateSheet();
  assertAdmin(ss, email);
  var r = runBackup(true);
  if (!r.ok) throw new Error('백업에 실패했습니다: ' + (r.error || ''));
  return { ok: true, status: getBackupStatus() };
}

/* ================= 유틸 ================= */

function getSessionEmail() {
  try { return (Session.getActiveUser().getEmail() || '').toLowerCase(); }
  catch (e) { return ''; }
}

function nowStr() {
  return Utilities.formatDate(new Date(), 'America/New_York', 'yyyy-MM-dd HH:mm:ss');
}

function cleanStr(v, max) {
  var s = (v === null || v === undefined) ? '' : String(v);
  s = s.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  return max ? s.slice(0, max) : s;
}

/** 본문용 정리: 줄바꿈은 보존하고 앞뒤 공백만 제거 */
function cleanText(v, max) {
  var s = (v === null || v === undefined) ? '' : String(v);
  s = s.replace(/\r\n/g, '\n').replace(/^\s+|\s+$/g, '');
  return max ? s.slice(0, max) : s;
}

function isoStr(d) {
  return Utilities.formatDate(d, 'Etc/UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'");
}

/** nowStr() 형식('yyyy-MM-dd HH:mm:ss')을 Date로 복원 */
function parseLogTime(s) {
  if (!s) return null;
  var d = new Date(String(s).replace(' ', 'T'));
  return isNaN(d.getTime()) ? null : d;
}

// CODEOWNERS 알림 테스트용 주석 (테스트 후 PR을 병합하지 않고 닫습니다)
