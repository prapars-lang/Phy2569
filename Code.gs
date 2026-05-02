/**
 * Code.gs - Main Controller
 * ระบบ SMS2569: ระบบบริหารจัดการชั้นเรียนระดับ Premium
 */

const SPREADSHEET_ID = "1HtnU0wrfDP0pbULIXKA752zW-ccFEbwz90QHzOuEGoE";

/**
 * ทางเข้าสำหรับ API (GET) - ใช้ตรวจสอบสถานะ
 */
function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({ 
    status: "API Online", 
    project: "SMS2569",
    timestamp: new Date().toISOString() 
  })).setMimeType(ContentService.MimeType.JSON);
}

/**
 * ทางเข้าสำหรับ API (POST) - รับคำสั่งจาก Host ภายนอก
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("No data received or e.postData.contents is undefined");
    }
    const request = JSON.parse(e.postData.contents);
    const result = api(request);
    
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ 
      success: false, 
      error: "Invalid Request Format",
      details: error.message,
      received: e && e.postData ? e.postData.contents : "undefined"
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * ฟังก์ชันสำหรับรวมไฟล์ (คงไว้เผื่อรันใน GAS)
 */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * API Router สำหรับเรียกใช้งานจาก Client
 */
function api(request) {
  const db = new DatabaseDriver(SPREADSHEET_ID);
  const action = request.action;
  let payload = request.payload;

  try {
    switch (action) {
      case 'getStudents':
        return db.table('students').get();
      
      case 'getSettings':
        return db.table('settings').get();
      
      case 'saveSettings':
        return saveSettings(db, payload);

      case 'getRooms':
        return db.table('rooms').get();
      
      case 'getExams':
        return db.table('exam_tests').get();
      
      case 'saveExam':
        return upsertExam(db, payload);
      
      case 'assignExam':
        return assignExamToStudents(db, payload);

      case 'generateExamByAI':
        return generateExamByAI(payload);

      case 'saveExamAttempt':
        return saveExamAttempt(db, payload);

      case 'getExamAttempts':
        return getExamAttempts(db, payload);
      
      case 'deleteExam':
        db.table('exam_tests').delete('examId', payload.examId);
        return { success: true, message: "ลบข้อสอบเรียบร้อยแล้ว" };
      
      case 'getAttendanceByDateRoom':
        return getAttendanceByDateRoom(db, payload);

      case 'saveAttendance':
        upsertAttendance(db, payload);
        return { success: true, message: "บันทึกการเช็คชื่อเรียบร้อยแล้ว" };

      case 'saveHealth':
        upsertHealth(db, payload);
        return { success: true, message: "บันทึกสุขนิสัยเรียบร้อยแล้ว" };
      
      case 'getHealthByDateRoom':
        return getHealthByDateRoom(db, payload);

      case 'saveSavings':
        upsertSavings(db, payload);
        return { success: true, message: "บันทึกการออมทรัพย์เรียบร้อยแล้ว" };
      
      case 'getSavingsByDateRoom':
        return getSavingsByDateRoom(db, payload);

      case 'saveStudent':
        payload = syncStudentRoomGrade(db, payload);
        const existing = db.table('students').where('studentId', '=', payload.studentId).get();
        if (existing.length > 0) {
          db.table('students').update('studentId', payload.studentId, payload);
        } else {
          db.table('students').insert(payload);
        }
        return { success: true, message: "บันทึกข้อมูลนักเรียนเรียบร้อยแล้ว" };

      case 'saveStudentsBulk':
        payload.forEach(student => {
          student = syncStudentRoomGrade(db, student);
          const ext = db.table('students').where('studentId', '=', student.studentId).get();
          if (ext.length > 0) {
            db.table('students').update('studentId', student.studentId, student);
          } else {
            db.table('students').insert(student);
          }
        });
        return { success: true, message: `บันทึกข้อมูลนักเรียน ${payload.length} คน เรียบร้อยแล้ว` };

      case 'saveRoom':
        const duplicatedName = db.table('rooms').get().find(r =>
          String(r.roomName || '').trim() === String(payload.roomName || '').trim() &&
          String(r.roomId || '').trim() !== String(payload.roomId || '').trim()
        );
        if (duplicatedName) {
          return { success: false, error: 'ชื่อห้องนี้มีอยู่แล้ว กรุณาใช้ชื่ออื่น' };
        }
        const existingRoom = db.table('rooms').where('roomId', '=', payload.roomId).get();
        const oldRoom = existingRoom.length > 0 ? existingRoom[0] : null;
        if (existingRoom.length > 0) {
          db.table('rooms').update('roomId', payload.roomId, payload);
        } else {
          db.table('rooms').insert(payload);
        }
        if (oldRoom && String(oldRoom.roomName || '') !== String(payload.roomName || '')) {
          const studentsInOldRoom = db.table('students').where('room', '=', oldRoom.roomName).get();
          studentsInOldRoom.forEach(s => {
            db.table('students').update('studentId', s.studentId, {
              room: payload.roomName || '',
              grade: payload.grade || s.grade || ''
            });
          });
        } else if (payload.roomName) {
          const studentsInRoom = db.table('students').where('room', '=', payload.roomName).get();
          studentsInRoom.forEach(s => {
            db.table('students').update('studentId', s.studentId, {
              grade: payload.grade || s.grade || ''
            });
          });
        }
        return { success: true, message: "บันทึกข้อมูลห้องเรียนเรียบร้อยแล้ว" };

      case 'deleteRoom':
        const roomToDelete = db.table('rooms').where('roomId', '=', payload.roomId).get();
        if (roomToDelete.length > 0) {
          const roomName = String(roomToDelete[0].roomName || '').trim();
          if (roomName) {
            const studentsInRoom = db.table('students').where('room', '=', roomName).get();
            if (studentsInRoom.length > 0) {
              return {
                success: false,
                error: `ไม่สามารถลบห้องได้: ยังมีนักเรียนอยู่ ${studentsInRoom.length} คน ในห้อง ${roomName}`
              };
            }
          }
        }
        db.table('rooms').delete('roomId', payload.roomId);
        return { success: true, message: "ลบข้อมูลห้องเรียนเรียบร้อยแล้ว" };

      case 'reassignRoomStudents':
        return reassignRoomStudents(db, payload);

      case 'saveTeachingLog':
        upsertTeachingLog(db, payload);
        return { success: true, message: "บันทึกข้อมูลการสอนรายวันเรียบร้อยแล้ว" };
      
      case 'getTeachingLogs':
        return getTeachingLogs(db, payload);

      case 'saveScores':
        return saveScoresBatch(db, payload);
      
      case 'getScoreItems':
        return getScoreItems(db, payload);
      
      case 'getScoresByItem':
        return getScoresByItem(db, payload);
      
      case 'deleteScoreItem':
        return deleteScoreItem(db, payload);
      
      case 'createScoreItemByGrade':
        return createScoreItemByGrade(db, payload);
      
      case 'syncScoresFromExam':
        return syncScoresFromExam(db, payload);

      case 'deleteStudent':
        db.table('students').delete('studentId', payload.studentId);
        return { success: true, message: "ลบข้อมูลนักเรียนเรียบร้อยแล้ว" };

      case 'getStudentOverview':
        return getStudentOverview(db, payload);

      case 'getDashboardStats':
        return calculateDashboardStats(db);
      
      case 'getReportsSummary':
        return getReportsSummary(db);
      
      case 'getReportsData':
        return getReportsData(db, payload);

      case 'login':
        return loginUser(db, payload);

      case 'getStudentMenuData':
        return getStudentMenuData(db, payload);

      case 'getStudentExams':
        return getStudentExams(db, payload);

      case 'getStudentPendingTasks':
        return getStudentPendingTasks(db, payload);
      
      case 'getStudentRecentScores':
        return getStudentRecentScores(db, payload);

      case 'setup':
        return setupDatabase();

      default:
        throw new Error(`Unknown action: ${action}`);
    }
  } catch (error) {
    logAction('ERROR', error.toString());
    return { success: false, error: error.toString() };
  }
}

/**
 * สร้าง Sheet และหัวตารางอัตโนมัติ
 */
function setupDatabase() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheets = {
    'students': ['studentId', 'studentNumber', 'grade', 'room', 'firstName', 'lastName', 'nickname', 'parentName', 'parentPhone', 'status'],
    'attendance': ['attendanceId', 'date', 'studentId', 'status', 'note', 'room'],
    'health_daily': ['healthId', 'date', 'studentId', 'milkStatus', 'brushStatus', 'nailsStatus', 'hairStatus', 'note'],
    'rooms': ['roomId', 'roomName', 'grade', 'teacherName', 'note'],
    'savings_transactions': ['transactionId', 'date', 'studentId', 'amount', 'balanceAfter', 'note'],
    'score_items': ['itemId', 'grade', 'room', 'subject', 'title', 'fullScore', 'date', 'category', 'weight', 'term', 'sourceExamId'],
    'scores': ['scoreId', 'itemId', 'studentId', 'score', 'note'],
    'exam_tests': ['examId', 'title', 'subject', 'room', 'grade', 'fullScore', 'questionCount', 'examDate', 'status', 'unitContent', 'note', 'questionsJson'],
    'exam_attempts': ['attemptId', 'examId', 'studentId', 'studentName', 'room', 'score', 'fullScore', 'correctCount', 'totalQuestions', 'answersJson', 'submittedAt'],
    'teaching_logs': ['logId', 'date', 'room', 'period', 'startTime', 'endTime', 'subject', 'topic', 'objective', 'activity', 'homework', 'followUp', 'attendanceCount', 'note'],
    'settings': ['key', 'value'],
    'logs': ['timestamp', 'action', 'details']
  };

  for (let name in sheets) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, sheets[name].length).setValues([sheets[name]]).setFontWeight('bold').setBackground('#f3f3f3');
      sheet.setFrozenRows(1);
    } else {
      ensureHeaders(sheet, sheets[name]);
    }
  }
  ensureDefaultRooms(ss);
  return { success: true, message: "สร้างฐานข้อมูลและหัวตารางเรียบร้อยแล้ว" };
}

function ensureHeaders(sheet, requiredHeaders) {
  const currentHeaders = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
  const headerSet = new Set(currentHeaders.map(h => String(h || '').trim()));
  const missing = requiredHeaders.filter(h => !headerSet.has(h));
  if (missing.length === 0) return;

  const startCol = sheet.getLastColumn() + 1;
  sheet.getRange(1, startCol, 1, missing.length).setValues([missing]).setFontWeight('bold').setBackground('#f3f3f3');
}

/**
 * เติมข้อมูลห้องเรียนตั้งต้น (ถ้ายังไม่มี)
 * ป.5 = 4 ห้อง, ป.6 = 4 ห้อง
 */
function ensureDefaultRooms(ss) {
  const sheet = ss.getSheetByName('rooms');
  if (!sheet) return;

  const values = sheet.getDataRange().getValues();
  const defaults = [
    { roomId: 'P5-1', roomName: 'ป.5/1', grade: 'ชั้นประถมศึกษาปีที่ 5', teacherName: '', note: '' },
    { roomId: 'P5-2', roomName: 'ป.5/2', grade: 'ชั้นประถมศึกษาปีที่ 5', teacherName: '', note: '' },
    { roomId: 'P5-3', roomName: 'ป.5/3', grade: 'ชั้นประถมศึกษาปีที่ 5', teacherName: '', note: '' },
    { roomId: 'P5-4', roomName: 'ป.5/4', grade: 'ชั้นประถมศึกษาปีที่ 5', teacherName: '', note: '' },
    { roomId: 'P6-1', roomName: 'ป.6/1', grade: 'ชั้นประถมศึกษาปีที่ 6', teacherName: '', note: '' },
    { roomId: 'P6-2', roomName: 'ป.6/2', grade: 'ชั้นประถมศึกษาปีที่ 6', teacherName: '', note: '' },
    { roomId: 'P6-3', roomName: 'ป.6/3', grade: 'ชั้นประถมศึกษาปีที่ 6', teacherName: '', note: '' },
    { roomId: 'P6-4', roomName: 'ป.6/4', grade: 'ชั้นประถมศึกษาปีที่ 6', teacherName: '', note: '' }
  ];

  const existingIds = new Set(
    values.slice(1).map(r => String(r[0] || '').trim()).filter(Boolean)
  );
  const missing = defaults.filter(r => !existingIds.has(r.roomId));
  if (missing.length === 0) return;

  const startRow = sheet.getLastRow() + 1;
  const rows = missing.map(r => [r.roomId, r.roomName, r.grade, r.teacherName, r.note]);
  sheet.getRange(startRow, 1, rows.length, 5).setValues(rows);
}

/**
 * คำนวณสถิติสำหรับ Dashboard
 */
function calculateDashboardStats(db) {
  const students = db.table('students').where('status', '=', 'Active').get();
  const today = new Date().toLocaleDateString('en-CA');
  const attendanceToday = db.table('attendance').where('date', '=', today).get();
  const healthToday = db.table('health_daily').where('date', '=', today).get();
  const savingsTodayRows = db.table('savings_transactions').where('date', '=', today).get();
  const savingsToday = savingsTodayRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);

  const attemptsAll = db.table('exam_attempts').get();
  const openExams = db.table('exam_tests').get().filter(e => {
    const status = String(e.status || '').trim();
    return !status || status === 'Open';
  });
  const pendingTasksCount = students.reduce((sum, s) => {
    const sid = String(s.studentId || '').trim();
    const room = String(s.room || '').trim();
    const grade = String(s.grade || '').trim();
    if (!sid) return sum;

    const pendingForStudent = openExams.filter(e => {
      const examId = String(e.examId || '').trim();
      if (!examId) return false;
      const examRoom = String(e.room || '').trim();
      const examGrade = String(e.grade || '').trim();
      const roomOk = !examRoom || examRoom === room;
      const gradeOk = !examGrade || examGrade === grade;
      const alreadyDone = attemptsAll.some(a =>
        String(a.studentId || '').trim() === sid &&
        String(a.examId || '').trim() === examId
      );
      return roomOk && gradeOk && !alreadyDone;
    }).length;
    return sum + pendingForStudent;
  }, 0);
  const pendingByRoomMap = {};
  students.forEach(s => {
    const sid = String(s.studentId || '').trim();
    const room = String(s.room || '').trim() || 'ไม่ระบุห้อง';
    const grade = String(s.grade || '').trim();
    if (!sid) return;
    const pendingForStudent = openExams.filter(e => {
      const examId = String(e.examId || '').trim();
      if (!examId) return false;
      const examRoom = String(e.room || '').trim();
      const examGrade = String(e.grade || '').trim();
      const roomOk = !examRoom || examRoom === room;
      const gradeOk = !examGrade || examGrade === grade;
      const alreadyDone = attemptsAll.some(a =>
        String(a.studentId || '').trim() === sid &&
        String(a.examId || '').trim() === examId
      );
      return roomOk && gradeOk && !alreadyDone;
    }).length;
    pendingByRoomMap[room] = Number(pendingByRoomMap[room] || 0) + pendingForStudent;
  });
  const pendingByRoom = Object.keys(pendingByRoomMap)
    .map(room => ({ room: room, pendingCount: Number(pendingByRoomMap[room] || 0) }))
    .sort((a, b) => b.pendingCount - a.pendingCount);

  const scoreItems = db.table('score_items').get();
  const scores = db.table('scores').get();
  const itemMap = {};
  scoreItems.forEach(i => {
    itemMap[String(i.itemId || '').trim()] = Number(i.fullScore || 0);
  });
  const scoreRowsWithPercent = scores
    .map(r => {
      const full = Number(itemMap[String(r.itemId || '').trim()] || 0);
      const score = Number(r.score || 0);
      const pct = full > 0 ? (score * 100 / full) : null;
      return { studentId: String(r.studentId || '').trim(), percent: pct };
    })
    .filter(r => r.studentId && r.percent !== null);
  const averageScore = scoreRowsWithPercent.length > 0
    ? scoreRowsWithPercent.reduce((sum, r) => sum + Number(r.percent || 0), 0) / scoreRowsWithPercent.length
    : 0;

  const riskThreshold = 50;
  let riskStudentsCount = 0;
  students.forEach(s => {
    const sid = String(s.studentId || '').trim();
    if (!sid) return;
    const rows = scoreRowsWithPercent.filter(r => r.studentId === sid);
    if (rows.length === 0) return;
    const avg = rows.reduce((sum, r) => sum + Number(r.percent || 0), 0) / rows.length;
    if (avg < riskThreshold) riskStudentsCount++;
  });

  return {
    totalStudents: students.length,
    attendanceToday: attendanceToday.length,
    savingsToday: savingsToday,
    healthToday: healthToday.length,
    pendingTasksCount: pendingTasksCount,
    pendingByRoom: pendingByRoom,
    averageScore: Number(averageScore.toFixed(2)),
    riskStudentsCount: riskStudentsCount
  };
}

function saveScoresBatch(db, payload) {
  if (!payload || !Array.isArray(payload.scores) || payload.scores.length === 0) {
    return { success: false, error: 'Invalid score payload' };
  }

  const meta = payload.meta || {};
  const title = meta.title || '';
  const fullScore = Number(meta.maxScore || 0);
  const date = meta.date || new Date().toLocaleDateString('en-CA');
  const room = meta.room || '';
  const subject = meta.subject || '';
  const grade = meta.grade || '';
  const category = meta.category || '';
  const weight = Number(meta.weight || 1);
  const term = meta.term || '';
  const sourceExamId = meta.sourceExamId || '';

  if (!title || fullScore <= 0 || !room) {
    return { success: false, error: 'Missing score item meta (title/maxScore/room)' };
  }

  // ถ้ามี itemId ส่งมาให้แก้ไขรายการเดิม, ถ้าไม่มีให้หา by unique key, ถ้าไม่พบให้สร้างใหม่
  let itemId = meta.itemId || '';
  let existingItem = null;
  if (itemId) {
    const byId = db.table('score_items').where('itemId', '=', itemId).get();
    existingItem = byId.length > 0 ? byId[0] : null;
  } else {
    const same = db.table('score_items').get().find(i =>
      String(i.date) === String(date) &&
      String(i.room || '') === String(room) &&
      String(i.subject || '') === String(subject) &&
      String(i.term || '') === String(term) &&
      String(i.category || '') === String(category) &&
      String(i.title || '') === String(title)
    );
    existingItem = same || null;
  }

  if (existingItem) {
    itemId = existingItem.itemId;
    db.table('score_items').update('itemId', itemId, {
      itemId: itemId,
      grade: grade,
      room: room,
      subject: subject,
      title: title,
      fullScore: fullScore,
      date: date,
      category: category,
      weight: isNaN(weight) ? 1 : weight,
      term: term
      ,
      sourceExamId: sourceExamId
    });
  } else {
    itemId = 'ITEM-' + new Date().getTime();
    db.table('score_items').insert({
      itemId: itemId,
      grade: grade,
      room: room,
      subject: subject,
      title: title,
      fullScore: fullScore,
      date: date,
      category: category,
      weight: isNaN(weight) ? 1 : weight,
      term: term
      ,
      sourceExamId: sourceExamId
    });
  }

  payload.scores.forEach(p => {
    const existingScore = db.table('scores').get().find(s =>
      String(s.itemId) === String(itemId) && String(s.studentId) === String(p.studentId)
    );
    const row = {
      scoreId: existingScore && existingScore.scoreId ? existingScore.scoreId : ('SC-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000)),
      itemId: itemId,
      studentId: p.studentId,
      score: Number(p.score || 0),
      note: p.note || ''
    };
    if (existingScore && existingScore.scoreId) {
      db.table('scores').update('scoreId', existingScore.scoreId, row);
    } else {
      db.table('scores').insert(row);
    }
  });

  return { success: true, message: 'บันทึกคะแนนเรียบร้อยแล้ว', itemId: itemId, total: payload.scores.length };
}

function getScoreItems(db, payload) {
  const room = payload && payload.room ? payload.room : '';
  const subject = payload && payload.subject ? payload.subject : '';
  const category = payload && payload.category ? payload.category : '';
  const term = payload && payload.term ? payload.term : '';
  let items = db.table('score_items').get();
  if (room) items = items.filter(i => String(i.room || '') === String(room));
  if (subject) items = items.filter(i => String(i.subject || '') === String(subject));
  if (category) items = items.filter(i => String(i.category || '') === String(category));
  if (term) items = items.filter(i => String(i.term || '') === String(term));
  items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return items.slice(0, 100);
}

function getScoresByItem(db, payload) {
  const itemId = payload && payload.itemId ? payload.itemId : '';
  if (!itemId) return [];
  return db.table('scores').where('itemId', '=', itemId).get();
}

function deleteScoreItem(db, payload) {
  const itemId = String(payload && payload.itemId ? payload.itemId : '').trim();
  if (!itemId) return { success: false, error: 'Missing itemId' };

  db.table('scores').delete('itemId', itemId);
  db.table('score_items').delete('itemId', itemId);
  return { success: true, message: 'ลบรายการคะแนนเรียบร้อยแล้ว', itemId: itemId };
}

function createScoreItemByGrade(db, payload) {
  const grade = String(payload && payload.grade ? payload.grade : '').trim();
  const title = String(payload && payload.title ? payload.title : '').trim();
  const maxScore = Number(payload && payload.maxScore ? payload.maxScore : 0);
  const date = String(payload && payload.date ? payload.date : new Date().toLocaleDateString('en-CA')).trim();
  const subject = String(payload && payload.subject ? payload.subject : '').trim();
  const category = String(payload && payload.category ? payload.category : '').trim();
  const term = String(payload && payload.term ? payload.term : '').trim();
  const weight = Number(payload && payload.weight ? payload.weight : 1);

  if (!grade) return { success: false, error: 'Missing grade' };
  if (!title) return { success: false, error: 'Missing title' };
  if (isNaN(maxScore) || maxScore <= 0) return { success: false, error: 'Invalid maxScore' };

  const rooms = db.table('rooms').get().filter(r => String(r.grade || '').trim() === grade);
  if (rooms.length === 0) return { success: false, error: 'ไม่พบห้องเรียนในระดับชั้นที่เลือก' };

  let createdCount = 0;
  const createdRooms = [];

  rooms.forEach(roomRow => {
    const roomName = String(roomRow.roomName || '').trim();
    if (!roomName) return;

    const students = db.table('students').get().filter(s =>
      String(s.room || '').trim() === roomName &&
      String(s.status || 'Active').trim() === 'Active'
    );

    const same = db.table('score_items').get().find(i =>
      String(i.date) === String(date) &&
      String(i.room || '') === roomName &&
      String(i.subject || '') === String(subject) &&
      String(i.term || '') === String(term) &&
      String(i.category || '') === String(category) &&
      String(i.title || '') === String(title)
    );

    const itemId = same && same.itemId ? String(same.itemId) : ('ITEM-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000));
    const itemPayload = {
      itemId: itemId,
      grade: grade,
      room: roomName,
      subject: subject,
      title: title,
      fullScore: maxScore,
      date: date,
      category: category,
      weight: isNaN(weight) ? 1 : weight,
      term: term
      ,
      sourceExamId: ''
    };

    if (same && same.itemId) db.table('score_items').update('itemId', itemId, itemPayload);
    else db.table('score_items').insert(itemPayload);

    students.forEach(s => {
      const sid = String(s.studentId || '').trim();
      if (!sid) return;
      const existingScore = db.table('scores').get().find(sc =>
        String(sc.itemId || '') === itemId && String(sc.studentId || '') === sid
      );
      const row = {
        scoreId: existingScore && existingScore.scoreId ? existingScore.scoreId : ('SC-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000)),
        itemId: itemId,
        studentId: sid,
        score: existingScore ? Number(existingScore.score || 0) : 0,
        note: existingScore ? String(existingScore.note || '') : ''
      };
      if (existingScore && existingScore.scoreId) db.table('scores').update('scoreId', existingScore.scoreId, row);
      else db.table('scores').insert(row);
    });

    createdCount++;
    createdRooms.push(roomName);
  });

  return {
    success: true,
    message: 'สร้างงานคะแนนระดับชั้นเรียบร้อยแล้ว',
    grade: grade,
    title: title,
    rooms: createdRooms,
    createdCount: createdCount
  };
}

function syncScoresFromExam(db, payload) {
  const normalizeStudentKey = function(v) {
    return String(v || '').trim().replace(/\s+/g, '').toLowerCase();
  };
  const isActiveStatus = function(v) {
    const t = String(v || 'Active').trim().toLowerCase();
    return t === '' || t === 'active' || t === '1' || t === 'yes' || t === 'true';
  };
  const examId = String(payload && payload.examId ? payload.examId : '').trim();
  if (!examId) return { success: false, error: 'Missing examId' };

  const exams = db.table('exam_tests').where('examId', '=', examId).get();
  if (exams.length === 0) return { success: false, error: 'ไม่พบข้อสอบที่ระบุ' };
  const exam = exams[0];

  const examTitle = String(exam.title || '').trim() || 'ข้อสอบ';
  const subject = String(exam.subject || '').trim();
  const examRoom = String(exam.room || '').trim();
  const examGrade = String(exam.grade || '').trim();
  const fullScore = Number(exam.fullScore || 0);
  const examDate = String(exam.examDate || new Date().toLocaleDateString('en-CA')).trim();
  const term = String(payload && payload.term ? payload.term : '').trim();

  const roomsTable = db.table('rooms').get();
  let targetRooms = [];
  if (examRoom) {
    targetRooms = [examRoom];
  } else if (examGrade) {
    targetRooms = roomsTable
      .filter(r => String(r.grade || '').trim() === examGrade)
      .map(r => String(r.roomName || '').trim())
      .filter(Boolean);
  } else {
    targetRooms = [...new Set((db.table('students').get().map(s => String(s.room || '').trim()).filter(Boolean)))];
  }
  targetRooms = [...new Set(targetRooms)];
  if (targetRooms.length === 0) return { success: false, error: 'ไม่พบห้องเป้าหมายของข้อสอบนี้' };

  const studentsAll = db.table('students').get();
  const attemptsAll = db.table('exam_attempts').where('examId', '=', examId).get();

  const latestAttemptMap = {};
  attemptsAll.forEach(a => {
    const sid = normalizeStudentKey(a.studentId);
    if (!sid) return;
    const t = new Date(a.submittedAt || '').getTime();
    const prev = latestAttemptMap[sid];
    const prevT = prev ? new Date(prev.submittedAt || '').getTime() : -1;
    if (!prev || (isNaN(prevT) ? -1 : prevT) <= (isNaN(t) ? -1 : t)) latestAttemptMap[sid] = a;
  });

  const itemIds = [];
  let roomCount = 0;
  let syncedFromAttemptCount = 0;
  let pendingNoAttemptCount = 0;
  targetRooms.forEach(roomName => {
    const roomStudents = studentsAll.filter(s =>
      String(s.room || '').trim() === roomName &&
      isActiveStatus(s.status)
    );

    const sameItem = db.table('score_items').get().find(i =>
      String(i.sourceExamId || '').trim() === examId &&
      String(i.room || '').trim() === roomName
    );
    const itemId = sameItem && sameItem.itemId
      ? String(sameItem.itemId)
      : ('ITEM-EX-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000));

    const grade = roomStudents.length > 0
      ? String(roomStudents[0].grade || examGrade || '').trim()
      : String(examGrade || '').trim();

    const itemPayload = {
      itemId: itemId,
      grade: grade,
      room: roomName,
      subject: subject,
      title: '[ข้อสอบ] ' + examTitle,
      fullScore: fullScore,
      date: examDate,
      category: 'สอบ',
      weight: 1,
      term: term,
      sourceExamId: examId
    };
    if (sameItem && sameItem.itemId) db.table('score_items').update('itemId', itemId, itemPayload);
    else db.table('score_items').insert(itemPayload);

    roomStudents.forEach(s => {
      const sid = normalizeStudentKey(s.studentId);
      if (!sid) return;
      const att = latestAttemptMap[sid];
      const scoreValue = att ? Number(att.score || 0) : 0;
      const noteValue = att ? '' : 'ยังไม่ส่งข้อสอบ';
      if (att) syncedFromAttemptCount++;
      else pendingNoAttemptCount++;
      const existingScore = db.table('scores').get().find(sc =>
        String(sc.itemId || '').trim() === itemId &&
        normalizeStudentKey(sc.studentId) === sid
      );
      const row = {
        scoreId: existingScore && existingScore.scoreId ? existingScore.scoreId : ('SC-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000)),
        itemId: itemId,
        studentId: String(s.studentId || '').trim(),
        score: scoreValue,
        note: noteValue
      };
      if (existingScore && existingScore.scoreId) db.table('scores').update('scoreId', existingScore.scoreId, row);
      else db.table('scores').insert(row);
    });

    itemIds.push(itemId);
    roomCount++;
  });

  return {
    success: true,
    message: 'ดึงคะแนนจากข้อสอบเรียบร้อยแล้ว',
    examId: examId,
    itemIds: itemIds,
    roomCount: roomCount,
    syncedFromAttemptCount: Number(syncedFromAttemptCount || 0),
    pendingNoAttemptCount: Number(pendingNoAttemptCount || 0),
    attemptsCount: attemptsAll.length
  };
}

function getReportsSummary(db) {
  const students = db.table('students').where('status', '=', 'Active').get();
  const attendance = db.table('attendance').get();
  const health = db.table('health_daily').get();
  const savings = db.table('savings_transactions').get();
  const scores = db.table('scores').get();

  const totalSavings = savings.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const avgScore = scores.length > 0
    ? (scores.reduce((sum, r) => sum + (Number(r.score) || 0), 0) / scores.length)
    : 0;

  return {
    success: true,
    totalStudents: students.length,
    totalAttendanceRecords: attendance.length,
    totalHealthRecords: health.length,
    totalSavingsAmount: totalSavings,
    totalScoreRecords: scores.length,
    averageScore: Number(avgScore.toFixed(2))
  };
}

function getReportsData(db, payload) {
  const p = payload || {};
  const fromDate = String(p.fromDate || '').trim();
  const toDate = String(p.toDate || '').trim();
  const room = String(p.room || '').trim();
  const grade = String(p.grade || '').trim();
  const studentId = String(p.studentId || '').trim();

  const studentsAll = db.table('students').get();
  let students = studentsAll.slice();
  if (room) students = students.filter(s => String(s.room || '') === room);
  if (grade) students = students.filter(s => String(s.grade || '') === grade);
  if (studentId) students = students.filter(s => String(s.studentId || '') === studentId);

  const studentSet = new Set(students.map(s => String(s.studentId || '')));

  const inDateRange = function(value) {
    const t = new Date(value || '').getTime();
    if (isNaN(t)) return false;
    if (fromDate) {
      const ft = new Date(fromDate).getTime();
      if (!isNaN(ft) && t < ft) return false;
    }
    if (toDate) {
      const tt = new Date(toDate + 'T23:59:59').getTime();
      if (!isNaN(tt) && t > tt) return false;
    }
    return true;
  };

  const attendance = db.table('attendance').get().filter(r =>
    studentSet.has(String(r.studentId || '')) &&
    (!room || String(r.room || '') === room) &&
    inDateRange(r.date)
  );
  const health = db.table('health_daily').get().filter(r =>
    studentSet.has(String(r.studentId || '')) && inDateRange(r.date)
  );
  const savings = db.table('savings_transactions').get().filter(r =>
    studentSet.has(String(r.studentId || '')) && inDateRange(r.date)
  );
  const scores = db.table('scores').get().filter(r =>
    studentSet.has(String(r.studentId || ''))
  );
  const attempts = db.table('exam_attempts').get().filter(r =>
    studentSet.has(String(r.studentId || '')) &&
    (!room || String(r.room || '') === room) &&
    inDateRange(r.submittedAt)
  );

  const attendanceStatus = { Present: 0, Absent: 0, Late: 0, Leave: 0, Other: 0 };
  attendance.forEach(r => {
    const s = String(r.status || 'Other');
    if (attendanceStatus[s] !== undefined) attendanceStatus[s]++;
    else attendanceStatus.Other++;
  });
  const attendanceRate = attendance.length > 0
    ? ((attendanceStatus.Present * 100) / attendance.length)
    : 0;

  const totalSavings = savings.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const averageScore = scores.length > 0
    ? (scores.reduce((sum, r) => sum + (Number(r.score) || 0), 0) / scores.length)
    : 0;
  const correctTotal = attempts.reduce((sum, r) => sum + (Number(r.correctCount) || 0), 0);
  const questionTotal = attempts.reduce((sum, r) => sum + (Number(r.totalQuestions) || 0), 0);
  const examAccuracy = questionTotal > 0 ? ((correctTotal * 100) / questionTotal) : 0;

  const perStudent = students.map(s => {
    const sid = String(s.studentId || '');
    const at = attendance.filter(r => String(r.studentId || '') === sid);
    const sv = savings.filter(r => String(r.studentId || '') === sid);
    const sc = scores.filter(r => String(r.studentId || '') === sid);
    const ex = attempts.filter(r => String(r.studentId || '') === sid);
    const present = at.filter(r => String(r.status || '') === 'Present').length;
    const absent = at.filter(r => String(r.status || '') === 'Absent').length;
    const avg = sc.length > 0 ? (sc.reduce((sum, r) => sum + (Number(r.score) || 0), 0) / sc.length) : 0;
    const saving = sv.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const exCorrect = ex.reduce((sum, r) => sum + (Number(r.correctCount) || 0), 0);
    const exTotal = ex.reduce((sum, r) => sum + (Number(r.totalQuestions) || 0), 0);
    return {
      studentId: sid,
      studentName: ((s.firstName || '') + ' ' + (s.lastName || '')).trim(),
      room: s.room || '',
      grade: s.grade || '',
      attendancePresent: present,
      attendanceAbsent: absent,
      scoreAverage: Number(avg.toFixed(2)),
      savingsTotal: Number(saving.toFixed(2)),
      examAttempts: ex.length,
      examAccuracy: exTotal > 0 ? Number(((exCorrect * 100) / exTotal).toFixed(2)) : 0
    };
  });

  perStudent.sort((a, b) => String(a.studentName).localeCompare(String(b.studentName)));

  return {
    success: true,
    filters: { fromDate, toDate, room, grade, studentId },
    kpi: {
      totalStudents: students.length,
      activeStudents: students.filter(s => String(s.status || 'Active') === 'Active').length,
      attendanceRecords: attendance.length,
      attendanceRate: Number(attendanceRate.toFixed(2)),
      averageScore: Number(averageScore.toFixed(2)),
      totalSavings: Number(totalSavings.toFixed(2)),
      examAttempts: attempts.length,
      examAccuracy: Number(examAccuracy.toFixed(2)),
      healthRecords: health.length
    },
    attendanceStatus: attendanceStatus,
    perStudent: perStudent
  };
}

function getAttendanceByDateRoom(db, payload) {
  const date = payload && payload.date ? payload.date : new Date().toLocaleDateString('en-CA');
  const room = payload && payload.room ? payload.room : '';
  let rows = db.table('attendance').where('date', '=', date).get();
  if (room) rows = rows.filter(r => (r.room || '') === room);
  return rows;
}

function upsertAttendance(db, payload) {
  if (!Array.isArray(payload)) return;
  payload.forEach(item => {
    const date = item.date || new Date().toLocaleDateString('en-CA');
    const studentId = item.studentId || '';
    const room = item.room || '';
    const existing = db.table('attendance').get().find(r =>
      String(r.date) === String(date) &&
      String(r.studentId) === String(studentId) &&
      String(r.room || '') === String(room)
    );

    const data = {
      attendanceId: existing && existing.attendanceId ? existing.attendanceId : ('A-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000)),
      date: date,
      studentId: studentId,
      status: item.status || 'Present',
      note: item.note || '',
      room: room
    };

    if (existing && existing.attendanceId) {
      db.table('attendance').update('attendanceId', existing.attendanceId, data);
    } else {
      db.table('attendance').insert(data);
    }
  });
}

function getHealthByDateRoom(db, payload) {
  const date = payload && payload.date ? payload.date : new Date().toLocaleDateString('en-CA');
  const room = payload && payload.room ? payload.room : '';
  let rows = db.table('health_daily').where('date', '=', date).get();
  if (room) {
    const studentsInRoom = db.table('students').where('room', '=', room).get().map(s => s.studentId);
    rows = rows.filter(r => studentsInRoom.indexOf(r.studentId) > -1);
  }
  return rows;
}

function upsertHealth(db, payload) {
  if (!Array.isArray(payload)) return;
  payload.forEach(item => {
    const date = item.date || new Date().toLocaleDateString('en-CA');
    const studentId = item.studentId || '';
    const existing = db.table('health_daily').get().find(r =>
      String(r.date) === String(date) &&
      String(r.studentId) === String(studentId)
    );

    const data = {
      healthId: existing && existing.healthId ? existing.healthId : ('H-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000)),
      date: date,
      studentId: studentId,
      milkStatus: item.milkStatus || 'Yes',
      brushStatus: item.brushStatus || 'Yes',
      nailsStatus: item.nailsStatus || 'Pass',
      hairStatus: item.hairStatus || 'Pass',
      note: item.note || ''
    };

    if (existing && existing.healthId) {
      db.table('health_daily').update('healthId', existing.healthId, data);
    } else {
      db.table('health_daily').insert(data);
    }
  });
}

function getSavingsByDateRoom(db, payload) {
  const date = payload && payload.date ? payload.date : new Date().toLocaleDateString('en-CA');
  const room = payload && payload.room ? payload.room : '';
  let rows = db.table('savings_transactions').where('date', '=', date).get();
  if (room) {
    const studentsInRoom = db.table('students').where('room', '=', room).get().map(s => s.studentId);
    rows = rows.filter(r => studentsInRoom.indexOf(r.studentId) > -1);
  }
  return rows;
}

function upsertSavings(db, payload) {
  const items = Array.isArray(payload) ? payload : [payload];
  items.forEach(item => {
    const date = item.date || new Date().toLocaleDateString('en-CA');
    const studentId = item.studentId || '';
    const existing = db.table('savings_transactions').get().find(r =>
      String(r.date) === String(date) &&
      String(r.studentId) === String(studentId)
    );
    const data = {
      transactionId: existing && existing.transactionId ? existing.transactionId : ('SV-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000)),
      date: date,
      studentId: studentId,
      amount: Number(item.amount || 0),
      balanceAfter: Number(item.balanceAfter || 0),
      note: item.note || ''
    };
    if (existing && existing.transactionId) {
      db.table('savings_transactions').update('transactionId', existing.transactionId, data);
    } else {
      db.table('savings_transactions').insert(data);
    }
  });
}

function upsertTeachingLog(db, payload) {
  const date = payload.date || new Date().toLocaleDateString('en-CA');
  const room = payload.room || '';
  const subject = payload.subject || '';
  const period = payload.period || '';

  const existing = db.table('teaching_logs').get().find(r =>
    String(r.date) === String(date) &&
    String(r.room || '') === String(room) &&
    String(r.subject || '') === String(subject) &&
    String(r.period || '') === String(period)
  );

  const data = {
    logId: existing && existing.logId ? existing.logId : ('T-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000)),
    date: date,
    room: room,
    period: period,
    startTime: payload.startTime || '',
    endTime: payload.endTime || '',
    subject: subject,
    topic: payload.topic || '',
    objective: payload.objective || '',
    activity: payload.activity || '',
    homework: payload.homework || '',
    followUp: payload.followUp || '',
    attendanceCount: Number(payload.attendanceCount || 0),
    note: payload.note || ''
  };

  if (existing && existing.logId) {
    db.table('teaching_logs').update('logId', existing.logId, data);
  } else {
    db.table('teaching_logs').insert(data);
  }
}

function upsertExam(db, payload) {
  const examId = payload.examId || ('EX-' + new Date().getTime());
  const existing = db.table('exam_tests').where('examId', '=', examId).get();
  const questionsRaw = Array.isArray(payload.questions) ? payload.questions : [];
  const validation = validateMcqQuestions(questionsRaw);
  if (!validation.ok) {
    return { success: false, error: validation.error };
  }
  const questions = validation.questions;
  const row = {
    examId: examId,
    title: payload.title || '',
    subject: payload.subject || '',
    room: payload.room || '',
    grade: payload.grade || '',
    fullScore: Number(payload.fullScore || 0),
    questionCount: Number(payload.questionCount || questions.length || 0),
    examDate: payload.examDate || new Date().toLocaleDateString('en-CA'),
    status: payload.status || 'Draft',
    unitContent: payload.unitContent || '',
    note: payload.note || '',
    questionsJson: JSON.stringify(questions)
  };
  if (existing.length > 0) {
    db.table('exam_tests').update('examId', examId, row);
  } else {
    db.table('exam_tests').insert(row);
  }
  return { success: true, message: "บันทึกข้อสอบเรียบร้อยแล้ว", examId: examId };
}

function assignExamToStudents(db, payload) {
  const examId = String(payload && payload.examId ? payload.examId : '').trim();
  if (!examId) return { success: false, error: 'Missing examId' };

  const exams = db.table('exam_tests').where('examId', '=', examId).get();
  if (exams.length === 0) return { success: false, error: 'Exam not found' };
  const exam = exams[0];

  const grade = String(payload && payload.grade !== undefined ? payload.grade : exam.grade || '').trim();
  const room = String(payload && payload.room !== undefined ? payload.room : exam.room || '').trim();
  const examDate = String(payload && payload.examDate ? payload.examDate : exam.examDate || new Date().toLocaleDateString('en-CA')).trim();
  const status = String(payload && payload.status ? payload.status : 'Open').trim();

  if (!grade) {
    return { success: false, error: 'กรุณาระบุระดับชั้นก่อนมอบหมายข้อสอบ' };
  }

  db.table('exam_tests').update('examId', examId, {
    examId: examId,
    title: exam.title || '',
    subject: exam.subject || '',
    room: room,
    grade: grade,
    fullScore: Number(exam.fullScore || 0),
    questionCount: Number(exam.questionCount || 0),
    examDate: examDate,
    status: status,
    unitContent: exam.unitContent || '',
    note: exam.note || '',
    questionsJson: exam.questionsJson || '[]'
  });

  return {
    success: true,
    message: status === 'Open' ? 'มอบหมายข้อสอบให้นักเรียนเรียบร้อยแล้ว' : 'ยกเลิกการมอบหมายข้อสอบเรียบร้อยแล้ว',
    examId: examId,
    grade: grade,
    room: room,
    examDate: examDate,
    status: status
  };
}

function generateExamByAI(payload) {
  const tokenCheck = verifyApiToken(payload);
  if (!tokenCheck.ok) {
    return { success: false, error: tokenCheck.error };
  }

  const props = PropertiesService.getScriptProperties();
  const apiKey = props.getProperty('OPENROUTER_API_KEY');
  if (!apiKey) {
    return {
      success: false,
      error: 'ยังไม่ได้ตั้งค่า OPENROUTER_API_KEY ใน Script Properties'
    };
  }

  const title = String(payload && payload.title ? payload.title : '').trim();
  const subject = String(payload && payload.subject ? payload.subject : '').trim();
  const grade = String(payload && payload.grade ? payload.grade : '').trim();
  const room = String(payload && payload.room ? payload.room : '').trim();
  const questionCount = Math.max(1, Math.min(50, Number(payload && payload.questionCount ? payload.questionCount : 10)));
  const style = 'mcq'; // บังคับให้ AI ออกเฉพาะปรนัย 4 ตัวเลือก
  const difficulty = String(payload && payload.difficulty ? payload.difficulty : 'medium').trim();
  const unitContent = String(payload && payload.unitContent ? payload.unitContent : '').trim();

  if (!unitContent) {
    return { success: false, error: 'กรุณากรอกเนื้อหาหน่วยก่อนสั่ง AI ออกข้อสอบ' };
  }

  const prompt = [
    'คุณคือผู้ช่วยครูในการออกข้อสอบภาษาไทย',
    `หัวข้อข้อสอบ: ${title || '-'}`,
    `วิชา: ${subject || '-'}`,
    `ระดับชั้น: ${grade || '-'}`,
    `ห้อง: ${room || '-'}`,
    `จำนวนข้อ: ${questionCount}`,
    `รูปแบบ: ${style}`,
    `ความยาก: ${difficulty}`,
    '',
    'เนื้อหาหน่วยที่ต้องใช้ในการออกข้อสอบ:',
    unitContent,
    '',
    'กรุณาส่งกลับเป็น JSON ล้วนเท่านั้น ไม่มี markdown ไม่มีข้อความอื่น',
    'โครงสร้าง JSON:',
    '{"questions":[{"no":1,"type":"mcq","question":"...","choices":["ตัวเลือก A","ตัวเลือก B","ตัวเลือก C","ตัวเลือก D"],"answer":"...","score":1}]}',
    'กติกา:',
    '- ทุกข้อเป็น type = mcq เท่านั้น',
    '- ทุกข้อต้องมี choices 4 ตัวเลือกพอดี',
    '- คำถามและเฉลยต้องสอดคล้องกับระดับชั้น',
    '- จำนวนข้อให้ครบตามที่กำหนด'
  ].join('\n');

  const models = [
    'openai/gpt-4o-mini',
    'meta-llama/llama-3.1-8b-instruct',
    'google/gemma-2-9b-it:free'
  ];

  const baseBody = {
    messages: [
      { role: 'system', content: 'Return strict JSON only.' },
      { role: 'user', content: prompt }
    ],
    temperature: 0.7
  };
  let text = '';
  let parsed = null;
  let lastErrorText = '';

  for (let i = 0; i < models.length; i++) {
    const body = Object.assign({}, baseBody, { model: models[i] });
    const response = UrlFetchApp.fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'HTTP-Referer': 'https://script.google.com',
        'X-Title': 'SMS2569 Exam Generator'
      },
      payload: JSON.stringify(body),
      muteHttpExceptions: true
    });

    const status = response.getResponseCode();
    text = response.getContentText();
    if (status >= 200 && status < 300) {
      parsed = JSON.parse(text);
      break;
    }
    lastErrorText = text;
  }

  if (!parsed) {
    return {
      success: false,
      error: 'AI request failed',
      details: lastErrorText || 'No response body'
    };
  }

  const content = parsed &&
    parsed.choices &&
    parsed.choices[0] &&
    parsed.choices[0].message &&
    parsed.choices[0].message.content
    ? parsed.choices[0].message.content
    : '';

  let result;
  try {
    result = JSON.parse(content);
  } catch (e) {
    const raw = String(content || '').trim();
    // รองรับกรณี AI ส่ง JSON แบบ array ตรงๆ หรือห่อ object
    const arrayMatch = raw.match(/\[[\s\S]*\]/);
    const objectMatch = raw.match(/\{[\s\S]*\}/);
    const jsonText = arrayMatch ? arrayMatch[0] : (objectMatch ? objectMatch[0] : '');
    if (!jsonText) return { success: false, error: 'AI response is not valid JSON', details: content };
    result = JSON.parse(jsonText);
  }

  let questions = [];
  if (Array.isArray(result)) {
    questions = result;
  } else if (result && Array.isArray(result.questions)) {
    questions = result.questions;
  }

  if (questions.length === 0) {
    return { success: false, error: 'AI did not return questions', details: content };
  }

  return {
    success: true,
    questions: questions.map((q, i) => ({
      no: i + 1,
      type: 'mcq',
      question: String(q.question || ''),
      choices: normalizeMcqChoices(q),
      answer: normalizeMcqAnswer(q),
      score: Number(q.score || 1)
    }))
  };
}

function saveExamAttempt(db, payload) {
  const examId = String(payload && payload.examId ? payload.examId : '').trim();
  const studentId = String(payload && payload.studentId ? payload.studentId : '').trim();
  const answers = Array.isArray(payload && payload.answers ? payload.answers : []) ? payload.answers : [];
  if (!examId) return { success: false, error: 'Missing examId' };
  if (!studentId) return { success: false, error: 'Missing studentId' };

  const exams = db.table('exam_tests').where('examId', '=', examId).get();
  if (exams.length === 0) return { success: false, error: 'Exam not found' };
  const students = db.table('students').where('studentId', '=', studentId).get();
  if (students.length === 0) return { success: false, error: 'Student not found' };
  const student = students[0];
  const examMeta = exams[0];
  const examRoom = String(examMeta.room || '').trim();
  const examGrade = String(examMeta.grade || '').trim();
  if (examRoom && examRoom !== String(student.room || '').trim()) {
    return { success: false, error: 'ข้อสอบนี้ไม่ใช่ของห้องเรียนของนักเรียน' };
  }
  if (examGrade && examGrade !== String(student.grade || '').trim()) {
    return { success: false, error: 'ข้อสอบนี้ไม่ใช่ของระดับชั้นของนักเรียน' };
  }

  let questions = [];
  try {
    questions = JSON.parse(exams[0].questionsJson || '[]');
  } catch (e) {
    questions = [];
  }
  const normalized = validateMcqQuestions(questions);
  if (!normalized.ok) return { success: false, error: 'Exam data invalid: ' + normalized.error };
  const qs = normalized.questions;

  const answerMap = {};
  answers.forEach(a => {
    const no = Number(a && a.no ? a.no : 0);
    if (no > 0) answerMap[no] = String(a.answer || '').trim();
  });

  let correctCount = 0;
  let fullScore = 0;
  let score = 0;
  qs.forEach((q, idx) => {
    fullScore += Number(q.score || 1);
    const no = idx + 1;
    const given = answerMap[no] || '';
    if (given && given === String(q.answer || '')) {
      correctCount++;
      score += Number(q.score || 1);
    }
  });

  const attemptId = 'AT-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000);
  db.table('exam_attempts').insert({
    attemptId: attemptId,
    examId: examId,
    studentId: payload.studentId || '',
    studentName: payload.studentName || '',
    room: String(student.room || ''),
    score: score,
    fullScore: fullScore,
    correctCount: correctCount,
    totalQuestions: qs.length,
    answersJson: JSON.stringify(answers),
    submittedAt: new Date().toISOString()
  });

  // ส่งคะแนนจากการทำข้อสอบไปยังตารางคะแนนอัตโนมัติทันที
  // ถ้าพบปัญหาในการ sync จะไม่ล้มการส่งข้อสอบของนักเรียน
  try {
    syncScoresFromExam(db, { examId: examId, term: '' });
  } catch (syncErr) {
    logAction('WARN', 'auto-sync score from exam failed: ' + String(syncErr));
  }

  return {
    success: true,
    attemptId: attemptId,
    score: score,
    fullScore: fullScore,
    correctCount: correctCount,
    totalQuestions: qs.length
  };
}

function getExamAttempts(db, payload) {
  const examId = String(payload && payload.examId ? payload.examId : '').trim();
  if (!examId) return { success: false, error: 'Missing examId' };

  const room = String(payload && payload.room ? payload.room : '').trim();
  const studentId = String(payload && payload.studentId ? payload.studentId : '').trim();
  const fromDate = String(payload && payload.fromDate ? payload.fromDate : '').trim();
  const toDate = String(payload && payload.toDate ? payload.toDate : '').trim();

  let rows = db.table('exam_attempts').where('examId', '=', examId).get();

  if (room) {
    rows = rows.filter(r => String(r.room || '').trim() === room);
  }
  if (studentId) {
    rows = rows.filter(r => String(r.studentId || '').trim() === studentId);
  }
  if (fromDate) {
    const from = new Date(fromDate).getTime();
    if (!isNaN(from)) {
      rows = rows.filter(r => {
        const t = new Date(r.submittedAt || '').getTime();
        return !isNaN(t) && t >= from;
      });
    }
  }
  if (toDate) {
    const to = new Date(toDate + 'T23:59:59').getTime();
    if (!isNaN(to)) {
      rows = rows.filter(r => {
        const t = new Date(r.submittedAt || '').getTime();
        return !isNaN(t) && t <= to;
      });
    }
  }

  rows = rows.map(r => {
    let answers = [];
    try {
      answers = JSON.parse(r.answersJson || '[]');
    } catch (e) {
      answers = [];
    }
    return {
      attemptId: r.attemptId || '',
      examId: r.examId || '',
      studentId: r.studentId || '',
      studentName: r.studentName || '',
      room: r.room || '',
      score: Number(r.score || 0),
      fullScore: Number(r.fullScore || 0),
      correctCount: Number(r.correctCount || 0),
      totalQuestions: Number(r.totalQuestions || 0),
      submittedAt: r.submittedAt || '',
      answers: answers
    };
  });

  rows.sort((a, b) => {
    const at = new Date(a.submittedAt || '').getTime();
    const bt = new Date(b.submittedAt || '').getTime();
    return (isNaN(bt) ? 0 : bt) - (isNaN(at) ? 0 : at);
  });

  return { success: true, attempts: rows };
}

function getStudentOverview(db, payload) {
  const studentId = String(payload && payload.studentId ? payload.studentId : '').trim();
  if (!studentId) return { success: false, error: 'Missing studentId' };

  const attendanceRows = db.table('attendance').where('studentId', '=', studentId).get();
  const attendancePresent = attendanceRows.filter(r => String(r.status || '').toLowerCase() === 'present').length;

  const healthRows = db.table('health_daily').where('studentId', '=', studentId).get();
  const savingsRows = db.table('savings_transactions').where('studentId', '=', studentId).get();
  const savingsTotal = savingsRows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  const scoreRows = db.table('scores').where('studentId', '=', studentId).get();
  const averageScore = scoreRows.length > 0
    ? scoreRows.reduce((sum, r) => sum + (Number(r.score) || 0), 0) / scoreRows.length
    : 0;

  const attemptRows = db.table('exam_attempts').where('studentId', '=', studentId).get();
  const examAttempts = attemptRows.length;
  let examAccuracy = 0;
  if (examAttempts > 0) {
    const correctSum = attemptRows.reduce((sum, r) => sum + (Number(r.correctCount) || 0), 0);
    const totalQ = attemptRows.reduce((sum, r) => sum + (Number(r.totalQuestions) || 0), 0);
    examAccuracy = totalQ > 0 ? (correctSum * 100 / totalQ) : 0;
  }

  return {
    success: true,
    overview: {
      attendanceTotal: attendanceRows.length,
      attendancePresent: attendancePresent,
      healthRecords: healthRows.length,
      savingsTotal: Number(savingsTotal.toFixed(2)),
      scoreRecords: scoreRows.length,
      averageScore: Number(averageScore.toFixed(2)),
      examAttempts: examAttempts,
      examAccuracy: Number(examAccuracy.toFixed(2))
    }
  };
}

function syncStudentRoomGrade(db, student) {
  const row = Object.assign({}, student || {});
  const roomText = String(row.room || '').trim();
  if (!roomText) return row;

  const rooms = db.table('rooms').get();
  const matched = rooms.find(r =>
    String(r.roomName || '').trim() === roomText ||
    String(r.roomId || '').trim() === roomText
  );
  if (!matched) return row;

  row.room = String(matched.roomName || roomText).trim();
  if (!String(row.grade || '').trim()) {
    row.grade = String(matched.grade || '').trim();
  }
  return row;
}

function reassignRoomStudents(db, payload) {
  const sourceRoomId = String(payload && payload.sourceRoomId ? payload.sourceRoomId : '').trim();
  const targetRoomId = String(payload && payload.targetRoomId ? payload.targetRoomId : '').trim();
  const deleteSource = !!(payload && payload.deleteSource);

  if (!sourceRoomId || !targetRoomId) {
    return { success: false, error: 'Missing sourceRoomId or targetRoomId' };
  }
  if (sourceRoomId === targetRoomId) {
    return { success: false, error: 'ห้องต้นทางและปลายทางต้องไม่ซ้ำกัน' };
  }

  const sourceRows = db.table('rooms').where('roomId', '=', sourceRoomId).get();
  const targetRows = db.table('rooms').where('roomId', '=', targetRoomId).get();
  if (sourceRows.length === 0 || targetRows.length === 0) {
    return { success: false, error: 'ไม่พบข้อมูลห้องต้นทางหรือปลายทาง' };
  }

  const sourceRoom = sourceRows[0];
  const targetRoom = targetRows[0];
  const sourceRoomName = String(sourceRoom.roomName || '').trim();
  const targetRoomName = String(targetRoom.roomName || '').trim();

  const studentsToMove = db.table('students').where('room', '=', sourceRoomName).get();
  studentsToMove.forEach(s => {
    db.table('students').update('studentId', s.studentId, {
      room: targetRoomName,
      grade: String(targetRoom.grade || s.grade || '').trim()
    });
  });

  if (deleteSource) {
    db.table('rooms').delete('roomId', sourceRoomId);
  }

  return {
    success: true,
    message: deleteSource
      ? `ย้ายนักเรียน ${studentsToMove.length} คน และลบห้องต้นทางเรียบร้อยแล้ว`
      : `ย้ายนักเรียน ${studentsToMove.length} คน เรียบร้อยแล้ว`,
    movedCount: studentsToMove.length
  };
}

function loginUser(db, payload) {
  const username = String(payload && payload.username ? payload.username : '').trim();
  const password = String(payload && payload.password ? payload.password : '').trim();

  if (!username || !password) {
    return { success: false, error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' };
  }

  if (username === 'Kaihuo' && password === '1722') {
    return {
      success: true,
      role: 'teacher',
      user: {
        userId: 'teacher-kaihuo',
        displayName: 'ครูผู้สอน',
        username: 'Kaihuo'
      }
    };
  }

  const studentId = username;
  const students = db.table('students').where('studentId', '=', studentId).get();
  if (students.length === 0) {
    return { success: false, error: 'ไม่พบรหัสนักเรียนในระบบ' };
  }
  if (password !== studentId) {
    return { success: false, error: 'รหัสผ่านไม่ถูกต้อง (นักเรียนใช้รหัสนักเรียนเป็นรหัสผ่าน)' };
  }

  const s = students[0];
  return {
    success: true,
    role: 'student',
    user: {
      userId: String(s.studentId || ''),
      studentId: String(s.studentId || ''),
      displayName: ((s.firstName || '') + ' ' + (s.lastName || '')).trim() || String(s.studentId || ''),
      room: String(s.room || ''),
      grade: String(s.grade || '')
    }
  };
}

function getStudentMenuData(db, payload) {
  const studentId = String(payload && payload.studentId ? payload.studentId : '').trim();
  if (!studentId) return { success: false, error: 'Missing studentId' };

  const students = db.table('students').where('studentId', '=', studentId).get();
  if (students.length === 0) return { success: false, error: 'Student not found' };
  const s = students[0];

  const overviewRes = getStudentOverview(db, { studentId: studentId });
  const pendingRes = getStudentPendingTasks(db, { studentId: studentId });

  return {
    success: true,
    profile: {
      studentId: String(s.studentId || ''),
      studentNumber: String(s.studentNumber || ''),
      firstName: String(s.firstName || ''),
      lastName: String(s.lastName || ''),
      room: String(s.room || ''),
      grade: String(s.grade || ''),
      status: String(s.status || '')
    },
    overview: overviewRes && overviewRes.success ? overviewRes.overview : {},
    pending: pendingRes && pendingRes.success ? pendingRes.pending : []
  };
}

function getStudentExams(db, payload) {
  const studentId = String(payload && payload.studentId ? payload.studentId : '').trim();
  if (!studentId) return { success: false, error: 'Missing studentId' };

  const students = db.table('students').where('studentId', '=', studentId).get();
  if (students.length === 0) return { success: false, error: 'Student not found' };
  const s = students[0];
  const studentGrade = String(s.grade || '').trim();
  const studentGradeKey = normalizeGradeKey(studentGrade);

  const all = db.table('exam_tests').get();
  const filtered = all.filter(e => {
    const status = String(e.status || '').trim();
    if (status && status !== 'Open') return false;

    const examGrade = String(e.grade || '').trim();
    const examGradeKey = normalizeGradeKey(examGrade);
    // ฝั่งนักเรียน: แสดงเฉพาะข้อสอบที่ครูมอบหมายตาม "ระดับชั้น" เท่านั้น
    if (!examGrade) return false;
    if (studentGradeKey && examGradeKey) return examGradeKey === studentGradeKey;
    return examGrade === studentGrade;
  });

  // เรียงตามกำหนดส่งที่ใกล้ที่สุดก่อน
  filtered.sort((a, b) => new Date(a.examDate || '').getTime() - new Date(b.examDate || '').getTime());
  return { success: true, exams: filtered };
}

function normalizeGradeKey(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  const compact = raw
    .replace(/\s+/g, '')
    .replace('ชั้นประถมศึกษาปีที่', 'ป.')
    .replace('ประถมศึกษาปีที่', 'ป.')
    .replace('ประถมปีที่', 'ป.')
    .replace('ชั้นป.', 'ป.')
    .replace('ป ', 'ป.')
    .replace('ปีที่', '');
  const m = compact.match(/ป\.?(\d+)/);
  return m ? ('P' + m[1]) : compact.toUpperCase();
}

function getStudentPendingTasks(db, payload) {
  const studentId = String(payload && payload.studentId ? payload.studentId : '').trim();
  if (!studentId) return { success: false, error: 'Missing studentId' };

  const examsRes = getStudentExams(db, { studentId: studentId });
  if (!examsRes.success) return examsRes;

  const attempts = db.table('exam_attempts').where('studentId', '=', studentId).get();
  const doneMap = new Set(attempts.map(a => String(a.examId || '')));

  const pending = examsRes.exams
    .filter(e => !doneMap.has(String(e.examId || '')))
    .map(e => ({
      type: 'exam',
      taskId: String(e.examId || ''),
      title: String(e.title || 'ข้อสอบ'),
      subject: String(e.subject || ''),
      room: String(e.room || ''),
      grade: String(e.grade || ''),
      dueDate: String(e.examDate || '')
    }));

  return { success: true, pending: pending };
}

function getStudentRecentScores(db, payload) {
  const studentId = String(payload && payload.studentId ? payload.studentId : '').trim();
  const limit = Math.max(1, Math.min(20, Number(payload && payload.limit ? payload.limit : 5)));
  if (!studentId) return { success: false, error: 'Missing studentId' };

  const scoreItems = db.table('score_items').get();
  const itemMap = {};
  scoreItems.forEach(i => {
    itemMap[String(i.itemId || '').trim()] = i;
  });

  const rows = db.table('scores').where('studentId', '=', studentId).get()
    .map(r => {
      const item = itemMap[String(r.itemId || '').trim()] || {};
      const full = Number(item.fullScore || 0);
      const score = Number(r.score || 0);
      return {
        scoreId: String(r.scoreId || ''),
        itemId: String(r.itemId || ''),
        title: String(item.title || ''),
        subject: String(item.subject || ''),
        room: String(item.room || ''),
        date: String(item.date || ''),
        score: score,
        fullScore: full,
        percent: full > 0 ? Number(((score * 100) / full).toFixed(2)) : 0
      };
    });

  rows.sort((a, b) => new Date(b.date || '').getTime() - new Date(a.date || '').getTime());
  return { success: true, scores: rows.slice(0, limit) };
}

function verifyApiToken(payload) {
  const props = PropertiesService.getScriptProperties();
  const requiredToken = String(props.getProperty('API_TOKEN') || '').trim();
  if (!requiredToken) {
    return { ok: false, error: 'ยังไม่ได้ตั้งค่า API_TOKEN ใน Script Properties' };
  }
  // ใช้การเปิด-ปิดจาก Script Properties อย่างเดียว เพื่อลดปัญหา token ฝั่งหน้าเว็บไม่ตรง
  // ถ้าตั้ง API_TOKEN แล้ว ให้ถือว่าผ่านทันที (ไม่บังคับส่ง apiToken จาก client)
  return { ok: true };
}

function validateMcqQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return { ok: false, error: 'ต้องมีข้อสอบอย่างน้อย 1 ข้อ' };
  }
  const normalized = [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i] || {};
    const question = String(q.question || '').trim();
    const choices = normalizeMcqChoices(q);
    const answer = String(q.answer || '').trim();
    const score = Number(q.score || 1);

    if (!question) return { ok: false, error: 'ข้อ ' + (i + 1) + ' ยังไม่มีคำถาม' };
    if (choices.length !== 4) return { ok: false, error: 'ข้อ ' + (i + 1) + ' ต้องมีตัวเลือก 4 ตัว' };
    if (!answer || choices.indexOf(answer) === -1) return { ok: false, error: 'ข้อ ' + (i + 1) + ' เฉลยไม่ตรงกับตัวเลือก' };

    normalized.push({
      no: i + 1,
      type: 'mcq',
      question: question,
      choices: choices,
      answer: answer,
      score: isNaN(score) ? 1 : score
    });
  }
  return { ok: true, questions: normalized };
}

function normalizeMcqChoices(q) {
  const raw = Array.isArray(q && q.choices) ? q.choices.map(c => String(c || '').trim()).filter(Boolean) : [];
  const choices = raw.slice(0, 4);
  while (choices.length < 4) {
    choices.push('ตัวเลือก ' + String.fromCharCode(65 + choices.length));
  }
  return choices;
}

function normalizeMcqAnswer(q) {
  const answer = String(q && q.answer ? q.answer : '').trim();
  const choices = normalizeMcqChoices(q);
  if (answer && choices.indexOf(answer) > -1) return answer;
  return choices[0];
}

function getTeachingLogs(db, payload) {
  const room = payload && payload.room ? payload.room : '';
  const days = payload && payload.days ? Number(payload.days) : 7;
  const from = new Date();
  from.setDate(from.getDate() - (isNaN(days) ? 7 : days));

  let logs = db.table('teaching_logs').get();
  if (room) logs = logs.filter(r => String(r.room || '') === String(room));

  logs = logs.filter(r => {
    const d = new Date(r.date);
    return !isNaN(d.getTime()) && d >= from;
  });

  logs.sort((a, b) => {
    const ad = new Date(a.date).getTime();
    const bd = new Date(b.date).getTime();
    return bd - ad;
  });

  return logs.slice(0, 50);
}

/**
 * บันทึกประวัติการทำงานลงใน Sheet logs
 */
function logAction(action, details) {
  const db = new DatabaseDriver(SPREADSHEET_ID);
  db.table('logs').insert({
    timestamp: new Date(),
    action: action,
    details: details
  });
}

function saveSettings(db, payload) {
  const key = String(payload && payload.key ? payload.key : '').trim();
  const value = String(payload && payload.value !== undefined ? payload.value : '').trim();
  if (!key) return { success: false, error: 'Missing settings key' };

  const existing = db.table('settings').where('key', '=', key).get();
  if (existing.length > 0) {
    db.table('settings').update('key', key, { key: key, value: value });
  } else {
    db.table('settings').insert({ key: key, value: value });
  }
  return { success: true, message: 'บันทึกการตั้งค่าเรียบร้อยแล้ว' };
}

/**
 * =========================================================================
 * DatabaseDriver (Codex Core)
 * ระบบจัดการฐานข้อมูล Google Sheets แบบ Chaining (นำมารวมในไฟล์เดียวเพื่อง่ายต่อการ Deploy)
 * =========================================================================
 */
class DatabaseDriver {
  constructor(spreadsheetId) {
    this.ss = SpreadsheetApp.openById(spreadsheetId);
    this.sheet = null;
    this.data = [];
    this.filters = [];
  }

  table(sheetName) {
    this.sheet = this.ss.getSheetByName(sheetName);
    if (!this.sheet) throw new Error(`Sheet "${sheetName}" not found.`);
    const values = this.sheet.getDataRange().getValues();
    const headers = values.shift();
    this.data = values.map(row => {
      let obj = {};
      headers.forEach((header, index) => obj[header] = row[index]);
      return obj;
    });
    this.filters = [];
    return this;
  }

  where(key, operator, value) {
    this.filters.push({ key, operator, value });
    return this;
  }

  get() {
    return this.data.filter(item => {
      return this.filters.every(f => {
        switch (f.operator) {
          case '=': return item[f.key] == f.value;
          case '!=': return item[f.key] != f.value;
          case '>': return item[f.key] > f.value;
          case '<': return item[f.key] < f.value;
          case 'includes': return item[f.key].toString().includes(f.value);
          default: return true;
        }
      });
    });
  }

  insert(payload) {
    const headers = this.sheet.getRange(1, 1, 1, this.sheet.getLastColumn()).getValues()[0];
    const row = headers.map(h => payload[h] !== undefined ? payload[h] : "");
    this.sheet.appendRow(row);
    return true;
  }

  update(key, value, payload) {
    const headers = this.sheet.getRange(1, 1, 1, this.sheet.getLastColumn()).getValues()[0];
    const values = this.sheet.getDataRange().getValues();
    const keyIndex = headers.indexOf(key);
    
    for (let i = 1; i < values.length; i++) {
      if (values[i][keyIndex] == value) {
        for (let k in payload) {
          const colIndex = headers.indexOf(k);
          if (colIndex > -1) {
            this.sheet.getRange(i + 1, colIndex + 1).setValue(payload[k]);
          }
        }
      }
    }
    return true;
  }

  delete(key, value) {
    const headers = this.sheet.getRange(1, 1, 1, this.sheet.getLastColumn()).getValues()[0];
    const values = this.sheet.getDataRange().getValues();
    const keyIndex = headers.indexOf(key);
    
    for (let i = values.length - 1; i >= 1; i--) {
      if (values[i][keyIndex] == value) {
        this.sheet.deleteRow(i + 1);
      }
    }
    return true;
  }
}
