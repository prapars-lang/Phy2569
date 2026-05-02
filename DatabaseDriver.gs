/**
 * DatabaseDriver (Codex Core)
 * ระบบจัดการฐานข้อมูล Google Sheets แบบ Chaining
 */
class DatabaseDriver {
  constructor(spreadsheetId) {
    this.ss = SpreadsheetApp.openById(spreadsheetId);
    this.sheet = null;
    this.data = [];
    this.filters = [];
  }

  /**
   * เลือกตาราง (Sheet) ที่ต้องการทำงาน
   */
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

  /**
   * กรองข้อมูล (Filtering)
   */
  where(key, operator, value) {
    this.filters.push({ key, operator, value });
    return this;
  }

  /**
   * ดึงข้อมูลทั้งหมดที่ตรงกับเงื่อนไข
   */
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

  /**
   * เพิ่มข้อมูลใหม่
   */
  insert(payload) {
    const headers = this.sheet.getRange(1, 1, 1, this.sheet.getLastColumn()).getValues()[0];
    const row = headers.map(h => payload[h] !== undefined ? payload[h] : "");
    this.sheet.appendRow(row);
    return true;
  }

  /**
   * อัปเดตข้อมูล
   */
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

  /**
   * ลบข้อมูล
   */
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
