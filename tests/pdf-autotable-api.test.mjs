// #35: API surface of jsPDF 4 / jspdf-autotable 5 that pdfService relies on.
import assert from 'node:assert/strict';
import test from 'node:test';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable/es';

test('autoTable sets lastAutoTable.finalY and fires parse/draw hooks', () => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let parsed = 0, drawn = 0;
  autoTable(doc, {
    startY: 20, head: [['A', 'B']], body: [['x', '1'], ['y', '2']], theme: 'plain',
    styles: { cellPadding: { top: 1, bottom: 1, left: 1, right: 1 }, lineWidth: { bottom: .2 } },
    columnStyles: { 0: { cellWidth: 50 }, 1: { halign: 'right' } }, rowPageBreak: 'avoid', showHead: 'everyPage',
    margin: { left: 15, right: 15, top: 20, bottom: 20 },
    didParseCell: d => { parsed++; assert.ok(d.cell.styles.cellPadding); },
    didDrawCell: d => { drawn++; assert.ok(Array.isArray(d.cell.text)); },
  });
  assert.equal(parsed, 6);
  assert.equal(drawn, 6);
  assert.ok(doc.lastAutoTable.finalY > 20);
});
