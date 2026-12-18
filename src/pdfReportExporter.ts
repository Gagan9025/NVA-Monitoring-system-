import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface HandCaptureSide {
  xPct: number;
  yPct: number;
  trainerXPct: number;
  trainerYPct: number;
  driftX: number;
  driftY: number;
  driftDist: number;
  speedPct: number;
  status: string;
}

export interface HandTelemetry {
  left: HandCaptureSide;
  right: HandCaptureSide;
  symmetryPct: number;
  paceLabel: string;
  dominantDriftSide: string;
  captureSummary: string;
}

export interface PdfReportPayload {
  logoSrc?: string;
  generatedAt: string;
  trainerFileName: string;
  employeeFileName: string;
  trainerTime: number;
  empTime: number;
  empDuration: number;
  playbackRate: number;
  latencyMs: number;
  analysisMode: string;
  currentFinding: {
    stepNumber?: number;
    stepName?: string;
    trainerTime?: number;
    employeeTime?: number;
    color?: string;
    confidence?: number;
    mistakeHeadline?: string;
    exactObservation?: string;
    mismatchPoints?: string[];
    mismatchCategory?: string;
    identifiedMismatches?: Array<{
      category: string;
      area: string;
      detail: string;
      deltaPct?: number;
      severity?: string;
    }>;
    handTelemetry?: HandTelemetry;
    workActivity?: {
      activityType: string;
      workValidity: string;
      workSegregation: string;
      ruleText?: string;
    };
    expectedAction?: string;
    actualAction?: string;
    workingConditions?: {
      lighting?: string;
      ergonomics?: string;
      safety?: string;
    };
  };
  cycleMetrics: {
    vaSec: number;
    nvarSec: number;
    nvaSec: number;
    totalSec: number;
    totalFrames: number;
    vaPct: number;
    nvarPct: number;
    nvaPct: number;
    trainerMatchScore: number;
    indexedSteps: Array<{
      stepNumber: number;
      stepName: string;
      vaSec: number;
      nvarSec: number;
      nvaSec: number;
      totalSec: number;
      frames: number;
      vaPct: number;
      nvarPct: number;
      nvaPct: number;
      dominant: string;
      expectedAction?: string;
      toolsRequired?: string;
    }>;
    activityBreakdown?: Array<{
      activityType: string;
      workValidity: string;
      segregation: string;
      durationSec: number;
      frames: number;
      pct: number;
    }>;
  };
  timelineSegments: Array<{
    startTime: number;
    endTime: number;
    color: string;
    finding: {
      stepNumber?: number;
      stepName?: string;
      mistakeHeadline?: string;
      exactObservation?: string;
    };
  }>;
  mistakeHistory: Array<{
    employeeTime: number;
    color: string;
    stepNumber: number;
    stepName: string;
    mismatchCategory?: string;
    mistakeHeadline: string;
    exactObservation: string;
    expectedAction: string;
    actualAction?: string;
    mismatchPoints?: string[];
    identifiedMismatches?: Array<{
      category: string;
      area: string;
      detail: string;
      deltaPct?: number;
    }>;
    handTelemetry?: HandTelemetry;
  }>;
}

function sanitizePdfText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatSec(sec: number): string {
  if (!sec || sec < 0.05) return '0s';
  const rounded = Number(sec.toFixed(1));
  return Number.isInteger(rounded) ? `${Math.round(rounded)}s` : `${rounded.toFixed(1)}s`;
}

function drawImgElementToPngDataUrl(img: HTMLImageElement): string | null {
  try {
    const w = img.naturalWidth || img.width || 232;
    const h = img.naturalHeight || img.height || 232;
    if (w <= 0 || h <= 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        resolve(typeof reader.result === 'string' ? reader.result : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    } catch {
      resolve(null);
    }
  });
}

async function loadViaImageTag(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(drawImgElementToPngDataUrl(img));
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function loadImageAsDataUrl(src?: string): Promise<string | null> {
  const candidates = Array.from(new Set([src, '/logo.png'].filter((v): v is string => Boolean(v))));
  if (candidates.length === 0) return null;

  for (const candidate of candidates) {
    if (candidate.startsWith('data:image/png') || candidate.startsWith('data:image/jpeg')) {
      return candidate;
    }
  }

  // 1. Reuse already-loaded same-origin logo <img> in the DOM if available
  if (typeof document !== 'undefined') {
    const domImgs = Array.from(document.querySelectorAll('img'));
    for (const imgEl of domImgs) {
      if (
        imgEl.complete &&
        imgEl.naturalWidth > 0 &&
        (candidates.some((c) => imgEl.src.includes(c) || imgEl.getAttribute('src') === c) ||
          /logo/i.test(imgEl.alt || ''))
      ) {
        const dataUrl = drawImgElementToPngDataUrl(imgEl);
        if (dataUrl) return dataUrl;
      }
    }
  }

  // 2. Fetch directly as Blob -> Data URL (avoids crossOrigin cache conflicts)
  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate, { cache: 'force-cache' });
      if (res.ok) {
        const blob = await res.blob();
        const rawDataUrl = await blobToDataUrl(blob);
        if (rawDataUrl) {
          if (rawDataUrl.startsWith('data:image/png') || rawDataUrl.startsWith('data:image/jpeg')) {
            return rawDataUrl;
          }
          const converted = await loadViaImageTag(rawDataUrl);
          if (converted) return converted;
        }
      }
    } catch {
      // Try next candidate or Image fallback
    }
  }

  // 3. Fallback: direct <img> load without crossOrigin attribute
  for (const candidate of candidates) {
    const dataUrl = await loadViaImageTag(candidate);
    if (dataUrl) return dataUrl;
  }

  return null;
}

function ensureSpace(doc: jsPDF, currentY: number, neededHeight: number, topMargin = 14): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + neededHeight > pageHeight - 16) {
    doc.addPage();
    return topMargin;
  }
  return currentY;
}

function drawSectionHeading(doc: jsPDF, title: string, subtitle: string | null, x: number, y: number, w: number): number {
  doc.setFillColor(15, 23, 42);
  doc.rect(x, y, 2.2, subtitle ? 8.5 : 5.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(sanitizePdfText(title), x + 4.5, y + 4.2);

  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(sanitizePdfText(subtitle), x + 4.5, y + 8.2);
  }

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.line(x, y + (subtitle ? 10.2 : 7), x + w, y + (subtitle ? 10.2 : 7));
  return y + (subtitle ? 12.5 : 9.2);
}

export async function downloadMonitoringPdfReport(payload: PdfReportPayload): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 12;
  const contentW = pageWidth - margin * 2; // 186mm

  const logoDataUrl = await loadImageAsDataUrl(payload.logoSrc);

  // ---------------------------------------------------------------------------
  // 1. CORPORATE HEADER BANNER
  // ---------------------------------------------------------------------------
  let y = 12;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentW, 24, 2, 2, 'FD');

  let textLeft = margin + 4;
  const logoFormat = logoDataUrl?.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
  if (logoDataUrl) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(220, 38, 38);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin + 3, y + 2, 20, 20, 1.5, 1.5, 'FD');
      doc.addImage(logoDataUrl, logoFormat, margin + 4, y + 3, 18, 18);
      textLeft = margin + 26;
    } catch {
      textLeft = margin + 4;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('NVA-Monitoring system', textLeft, y + 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Process Compliance, Ergonomics, VA/NVAR/NVA & Audit Report', textLeft, y + 13.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(8, 145, 178);
  doc.text(sanitizePdfText(`Engine: ${payload.analysisMode}`), textLeft, y + 18.5);

  // Right-aligned header metadata
  const rightX = margin + contentW - 3.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(sanitizePdfText(`Generated: ${payload.generatedAt}`), rightX, y + 7.5, { align: 'right' });
  doc.text(
    sanitizePdfText(`Video Length: ${formatSec(payload.empDuration)} (${payload.playbackRate}x)`),
    rightX,
    y + 12.2,
    { align: 'right' }
  );
  doc.text(
    sanitizePdfText(
      `Analysed Cycle: ${formatSec(payload.cycleMetrics.totalSec)} (${payload.cycleMetrics.totalFrames} frames)`
    ),
    rightX,
    y + 16.9,
    { align: 'right' }
  );
  doc.text(sanitizePdfText(`Mistakes Logged: ${payload.mistakeHistory.length}`), rightX, y + 21.4, {
    align: 'right',
  });

  y += 28.5;

  // ---------------------------------------------------------------------------
  // 2. VIDEO SESSION & WORKING CONDITIONS
  // ---------------------------------------------------------------------------
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.8,
    },
    head: [['Trainer Reference Video', 'Employee Performance Video', 'Visibility & Light', 'Ergonomics', 'Safety / QC']],
    body: [
      [
        `${sanitizePdfText(payload.trainerFileName || 'Not uploaded')}\nRef Time: ${payload.trainerTime.toFixed(1)}s`,
        `${sanitizePdfText(payload.employeeFileName || 'Not uploaded')}\nTime: ${payload.empTime.toFixed(1)}s / ${formatSec(payload.empDuration)}`,
        sanitizePdfText(payload.currentFinding?.workingConditions?.lighting || 'Good Working Condition'),
        sanitizePdfText(payload.currentFinding?.workingConditions?.ergonomics || 'Balanced'),
        sanitizePdfText(payload.currentFinding?.workingConditions?.safety || 'Verified'),
      ],
    ],
    columnStyles: {
      0: { cellWidth: 42 },
      1: { cellWidth: 42 },
      2: { cellWidth: 38 },
      3: { cellWidth: 32 },
      4: { cellWidth: 32 },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 18) + 5;

  // ---------------------------------------------------------------------------
  // 3. 4-CARD KPI SUMMARY GRID (VA / NVAR / NVA / MATCH SCORE)
  // ---------------------------------------------------------------------------
  y = ensureSpace(doc, y, 42);
  y = drawSectionHeading(
    doc,
    'CYCLE TIME SEGREGATION KPI SUMMARY',
    'Value-Added (VA), Necessary NVA (NVAR), Non-Value-Added Waste (NVA) & Trainer Match Score',
    margin,
    y,
    contentW
  );

  const gap = 3;
  const cardW = (contentW - gap * 3) / 4;
  const cardH = 27;

  const kpiCards = [
    {
      title: 'Value-Added Time (VA)',
      pct: `${payload.cycleMetrics.vaPct}%`,
      badge: formatSec(payload.cycleMetrics.vaSec),
      desc: 'Exact match with Trainer standard',
      ratio: payload.cycleMetrics.vaPct,
      border: [16, 185, 129] as [number, number, number],
      bg: [236, 253, 245] as [number, number, number],
      accent: [4, 120, 87] as [number, number, number],
    },
    {
      title: 'Necessary NVA (NVAR)',
      pct: `${payload.cycleMetrics.nvarPct}%`,
      badge: formatSec(payload.cycleMetrics.nvarSec),
      desc: 'Handling, reach & setup adjustments',
      ratio: payload.cycleMetrics.nvarPct,
      border: [245, 158, 11] as [number, number, number],
      bg: [255, 251, 235] as [number, number, number],
      accent: [180, 83, 9] as [number, number, number],
    },
    {
      title: 'Non-Value-Added (NVA)',
      pct: `${payload.cycleMetrics.nvaPct}%`,
      badge: formatSec(payload.cycleMetrics.nvaSec),
      desc: 'Mistakes, creasing & deviations',
      ratio: payload.cycleMetrics.nvaPct,
      border: [225, 29, 72] as [number, number, number],
      bg: [255, 241, 242] as [number, number, number],
      accent: [190, 18, 60] as [number, number, number],
    },
    {
      title: 'Trainer Match Score',
      pct: `${payload.cycleMetrics.trainerMatchScore}%`,
      badge: `${payload.cycleMetrics.totalFrames} fr`,
      desc: `Analysed: ${formatSec(payload.cycleMetrics.totalSec)} (${payload.cycleMetrics.totalFrames} frames)`,
      ratio: payload.cycleMetrics.trainerMatchScore,
      border: [6, 182, 212] as [number, number, number],
      bg: [236, 254, 255] as [number, number, number],
      accent: [14, 116, 144] as [number, number, number],
    },
  ];

  kpiCards.forEach((card, idx) => {
    const cx = margin + idx * (cardW + gap);
    doc.setFillColor(...card.bg);
    doc.setDrawColor(...card.border);
    doc.setLineWidth(0.35);
    doc.roundedRect(cx, y, cardW, cardH, 1.8, 1.8, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...card.accent);
    doc.text(sanitizePdfText(card.title), cx + 2.5, y + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(card.pct, cx + 2.5, y + 12.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...card.accent);
    doc.text(card.badge, cx + cardW - 2.5, y + 12.2, { align: 'right' });

    // Progress bar
    const barX = cx + 2.5;
    const barY = y + 15.2;
    const barW = cardW - 5;
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(barX, barY, barW, 2, 0.8, 0.8, 'F');
    if (card.ratio > 0) {
      doc.setFillColor(...card.border);
      doc.roundedRect(barX, barY, Math.max(1.6, (barW * Math.min(100, card.ratio)) / 100), 2, 0.8, 0.8, 'F');
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    const wrapped = doc.splitTextToSize(sanitizePdfText(card.desc), barW);
    doc.text(wrapped.slice(0, 2), cx + 2.5, y + 20.8);
  });

  y += cardH + 5;

  // ---------------------------------------------------------------------------
  // 4. PROPORTIONAL CYCLE TIME SEGREGATION BAR
  // ---------------------------------------------------------------------------
  y = ensureSpace(doc, y, 28);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, y, contentW, 23, 1.8, 1.8, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('CYCLE TIME SEGREGATION BAR (VA vs. NVAR vs. NVA WASTE)', margin + 3, y + 4.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    sanitizePdfText(`Total Analysed Cycle: ${formatSec(payload.cycleMetrics.totalSec)}`),
    margin + contentW - 3,
    y + 4.8,
    { align: 'right' }
  );

  const segBarX = margin + 3;
  const segBarY = y + 7.2;
  const segBarW = contentW - 6;
  const segBarH = 6;

  doc.setFillColor(226, 232, 240);
  doc.roundedRect(segBarX, segBarY, segBarW, segBarH, 1, 1, 'F');

  if (payload.cycleMetrics.totalFrames === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'No playback frames analyzed yet. Start playback in Live Video Monitor to populate segregation.',
      segBarX + segBarW / 2,
      segBarY + 4.1,
      { align: 'center' }
    );
  } else {
    let curX = segBarX;
    const segments = [
      {
        label: 'VA',
        pct: payload.cycleMetrics.vaPct,
        fill: [16, 185, 129] as [number, number, number],
        text: [255, 255, 255] as [number, number, number],
      },
      {
        label: 'NVAR',
        pct: payload.cycleMetrics.nvarPct,
        fill: [245, 158, 11] as [number, number, number],
        text: [15, 23, 42] as [number, number, number],
      },
      {
        label: 'NVA',
        pct: payload.cycleMetrics.nvaPct,
        fill: [225, 29, 72] as [number, number, number],
        text: [255, 255, 255] as [number, number, number],
      },
    ];
    segments.forEach((s) => {
      if (s.pct <= 0) return;
      const w = (segBarW * s.pct) / 100;
      doc.setFillColor(...s.fill);
      doc.rect(curX, segBarY, w, segBarH, 'F');
      if (s.pct >= 10) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(...s.text);
        doc.text(`${s.label} ${s.pct}%`, curX + w / 2, segBarY + 4.1, { align: 'center' });
      }
      curX += w;
    });
  }

  // 3-column legend line
  const legY = y + 18.2;
  const legColW = segBarW / 3;
  const legItems = [
    {
      dot: [16, 185, 129] as [number, number, number],
      label: `VA: ${payload.cycleMetrics.vaPct}% (${formatSec(payload.cycleMetrics.vaSec)}) - Direct match`,
    },
    {
      dot: [245, 158, 11] as [number, number, number],
      label: `NVAR: ${payload.cycleMetrics.nvarPct}% (${formatSec(payload.cycleMetrics.nvarSec)}) - Setup/reach`,
    },
    {
      dot: [225, 29, 72] as [number, number, number],
      label: `NVA: ${payload.cycleMetrics.nvaPct}% (${formatSec(payload.cycleMetrics.nvaSec)}) - Waste/deviations`,
    },
  ];
  legItems.forEach((item, i) => {
    const lx = segBarX + i * legColW;
    doc.setFillColor(...item.dot);
    doc.rect(lx, legY - 2.3, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.9);
    doc.setTextColor(51, 65, 85);
    doc.text(sanitizePdfText(item.label), lx + 3.8, legY);
  });

  y += 27.5;

  // ---------------------------------------------------------------------------
  // 5. STEP-BY-STEP VA / NVAR / NVA BREAKDOWN TABLE
  // ---------------------------------------------------------------------------
  y = ensureSpace(doc, y, 30);
  y = drawSectionHeading(
    doc,
    'STEP-BY-STEP VA / NVAR / NVA BREAKDOWN',
    `${payload.cycleMetrics.indexedSteps.length} / 3 SOP Steps Indexed`,
    margin,
    y,
    contentW
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      valign: 'top',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.8,
    },
    head: [['Process Step & SOP Standard', 'Frames', 'Cycle', 'VA', 'NVAR', 'NVA', 'Primary']],
    body:
      payload.cycleMetrics.indexedSteps.length === 0
        ? [
            [
              {
                content: 'No indexed steps yet. Upload Trainer & Employee videos and start playback.',
                colSpan: 7,
                styles: { halign: 'center', textColor: [100, 116, 139], fontStyle: 'italic' },
              },
            ],
          ]
        : payload.cycleMetrics.indexedSteps.map((st) => [
            `Step ${st.stepNumber}: ${sanitizePdfText(st.stepName)}${
              st.expectedAction ? `\nSOP: ${sanitizePdfText(st.expectedAction)}` : ''
            }${st.toolsRequired ? `\nTools: ${sanitizePdfText(st.toolsRequired)}` : ''}`,
            String(st.frames),
            formatSec(st.totalSec),
            `${st.vaPct}% (${formatSec(st.vaSec)})`,
            `${st.nvarPct}% (${formatSec(st.nvarSec)})`,
            `${st.nvaPct}% (${formatSec(st.nvaSec)})`,
            st.dominant,
          ]),
    columnStyles: {
      0: { cellWidth: 74 },
      1: { cellWidth: 14, halign: 'right' },
      2: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
      3: { cellWidth: 21, halign: 'right', textColor: [4, 120, 87] },
      4: { cellWidth: 21, halign: 'right', textColor: [180, 83, 9] },
      5: { cellWidth: 21, halign: 'right', textColor: [190, 18, 60] },
      6: { cellWidth: 19, halign: 'center', fontStyle: 'bold' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 18) + 6;

  // ---------------------------------------------------------------------------
  // 5B. WORK PROCESS SEGREGATION BY ACTIVITY CONDITION
  // ---------------------------------------------------------------------------
  if (payload.cycleMetrics.activityBreakdown && payload.cycleMetrics.activityBreakdown.length > 0) {
    y = ensureSpace(doc, y, 30);
    y = drawSectionHeading(
      doc,
      'WORK PROCESS SEGREGATION BY CONDITION',
      'Stitching (Valid VA) | Picking Fabric (Valid Supporting NVAR) | Dropping Garment / Waste (Not Needed NVA)',
      margin,
      y,
      contentW
    );

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      tableWidth: contentW,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: 2.1,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.8,
      },
      head: [['Work Activity', 'Work Validity', 'Segregation', 'Frames', 'Duration', 'Share %']],
      body: payload.cycleMetrics.activityBreakdown.map((act) => [
        sanitizePdfText(act.activityType),
        act.workValidity === 'NOT_NEEDED' ? 'NOT NEEDED WORK' : 'VALID WORK',
        act.segregation,
        String(act.frames),
        formatSec(act.durationSec),
        `${act.pct}%`,
      ]),
      columnStyles: {
        0: { cellWidth: 66, fontStyle: 'bold' },
        1: { cellWidth: 38, halign: 'center', fontStyle: 'bold' },
        2: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
        3: { cellWidth: 18, halign: 'right' },
        4: { cellWidth: 22, halign: 'right' },
        5: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 1) {
          const val = String(data.cell.raw || '');
          if (val.includes('NOT NEEDED')) {
            data.cell.styles.fillColor = [254, 226, 226];
            data.cell.styles.textColor = [153, 27, 27];
          } else {
            data.cell.styles.fillColor = [209, 250, 229];
            data.cell.styles.textColor = [6, 95, 70];
          }
        }
      },
    });

    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 18) + 6;
  }

  // ---------------------------------------------------------------------------
  // 6. CURRENT LIVE INSPECTION FINDING & IDENTIFIED MISMATCH DATA
  // ---------------------------------------------------------------------------
  y = ensureSpace(doc, y, 36);
  y = drawSectionHeading(
    doc,
    'LIVE INSPECTION ASSESSMENT & MISMATCH DETAILS',
    `Current Frame Evaluation at Employee ${payload.empTime.toFixed(1)}s | Confidence: ${Math.round(
      (payload.currentFinding?.confidence || 0) * 100
    )}% | Latency: ${payload.latencyMs} ms`,
    margin,
    y,
    contentW
  );

  const findingRows: string[][] = [
    ['Active Status & Step', `${sanitizePdfText(payload.currentFinding?.color || 'GREY')} - Step ${payload.currentFinding?.stepNumber || 1}: ${sanitizePdfText(payload.currentFinding?.stepName || '')}`],
    ...(payload.currentFinding?.workActivity
      ? [
          [
            'Work Process Condition',
            `${payload.currentFinding.workActivity.workValidity === 'NOT_NEEDED' ? 'NOT NEEDED' : 'VALID'} (${payload.currentFinding.workActivity.workSegregation}) - ${sanitizePdfText(payload.currentFinding.workActivity.activityType)}`,
          ],
        ]
      : []),
    ['Assessment Headline', sanitizePdfText(payload.currentFinding?.mistakeHeadline || '-')],
    ['Exact Observation', sanitizePdfText(payload.currentFinding?.exactObservation || '-')],
    ['Trainer Standard (Expected)', sanitizePdfText(payload.currentFinding?.expectedAction || '-')],
    ['Employee Observed (Actual)', sanitizePdfText(payload.currentFinding?.actualAction || '-')],
  ];

  if (payload.currentFinding?.mismatchPoints && payload.currentFinding.mismatchPoints.length > 0) {
    findingRows.push([
      'Point-by-Point Check',
      payload.currentFinding.mismatchPoints.map((pt, i) => `${i + 1}. ${sanitizePdfText(pt)}`).join('\n'),
    ]);
  }

  if (payload.currentFinding?.identifiedMismatches && payload.currentFinding.identifiedMismatches.length > 0) {
    findingRows.push([
      'Identified Mismatch Data',
      payload.currentFinding.identifiedMismatches
        .map(
          (mm) =>
            `[${sanitizePdfText(mm.severity || 'ISSUE')}] ${sanitizePdfText(mm.category)} (${sanitizePdfText(mm.area)}${
              mm.deltaPct ? ` | ${mm.deltaPct}% delta` : ''
            }): ${sanitizePdfText(mm.detail)}`
        )
        .join('\n'),
    ]);
  }

  if (payload.currentFinding?.handTelemetry) {
    const ht = payload.currentFinding.handTelemetry;
    const fmt = (n: number) => `${n >= 0 ? '+' : ''}${n}%`;
    findingRows.push([
      'Hand Movement Capture',
      sanitizePdfText(
        `Left Hand: Pos (${ht.left.xPct}%, ${ht.left.yPct}%) vs Ref (${ht.left.trainerXPct}%, ${ht.left.trainerYPct}%) | Drift ${fmt(ht.left.driftX)}X, ${fmt(ht.left.driftY)}Y | Speed ${ht.left.speedPct}% [${ht.left.status}]\n` +
          `Right Hand: Pos (${ht.right.xPct}%, ${ht.right.yPct}%) vs Ref (${ht.right.trainerXPct}%, ${ht.right.trainerYPct}%) | Drift ${fmt(ht.right.driftX)}X, ${fmt(ht.right.driftY)}Y | Speed ${ht.right.speedPct}% [${ht.right.status}]\n` +
          `Coordination: Symmetry ${ht.symmetryPct}% | Pace: ${ht.paceLabel} | Focus: ${ht.dominantDriftSide}`
      ),
    ]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: 46, fontStyle: 'bold', fillColor: [248, 250, 252] },
      1: { cellWidth: 140 },
    },
    body: findingRows,
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 25) + 6;

  // ---------------------------------------------------------------------------
  // 7. AUDIT SUMMARY — ALL DETECTED DEVIATIONS & MISTAKES
  // ---------------------------------------------------------------------------
  y = ensureSpace(doc, y, 32);
  y = drawSectionHeading(
    doc,
    'AUDIT SUMMARY - ALL DETECTED MISTAKES & DEVIATIONS',
    `${payload.mistakeHistory.length} mistake${payload.mistakeHistory.length === 1 ? '' : 's'} logged during inspection`,
    margin,
    y,
    contentW
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    tableWidth: contentW,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.6,
      cellPadding: 2.1,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      valign: 'top',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.6,
    },
    head: [['Time', 'Severity', 'Process Step', 'Mismatch Category', 'Observed Deviation & Exact Details', 'Correct Standard Action']],
    body:
      payload.mistakeHistory.length === 0
        ? [
            [
              {
                content: 'No mistakes or deviations recorded for this inspection cycle.',
                colSpan: 6,
                styles: { halign: 'center', textColor: [100, 116, 139], fontStyle: 'italic' },
              },
            ],
          ]
        : payload.mistakeHistory.map((item) => {
            const detailLines = [sanitizePdfText(item.exactObservation)];
            if (item.actualAction && item.actualAction !== item.exactObservation) {
              detailLines.push(`Actual: ${sanitizePdfText(item.actualAction)}`);
            }
            if (item.identifiedMismatches && item.identifiedMismatches.length > 0) {
              item.identifiedMismatches.forEach((mm) => {
                detailLines.push(
                  `- ${sanitizePdfText(mm.category)} (${sanitizePdfText(mm.area)}${
                    mm.deltaPct ? `, ${mm.deltaPct}% delta` : ''
                  }): ${sanitizePdfText(mm.detail)}`
                );
              });
            }
            if (item.handTelemetry) {
              detailLines.push(`Hand Capture: ${sanitizePdfText(item.handTelemetry.captureSummary)}`);
            }
            return [
              `${item.employeeTime.toFixed(1)}s`,
              sanitizePdfText(item.color),
              `${item.stepNumber}. ${sanitizePdfText(item.stepName)}`,
              sanitizePdfText(item.mismatchCategory || item.mistakeHeadline),
              detailLines.join('\n'),
              sanitizePdfText(item.expectedAction),
            ];
          }),
    columnStyles: {
      0: { cellWidth: 14, fontStyle: 'bold' },
      1: { cellWidth: 17, halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: 28 },
      3: { cellWidth: 30, fontStyle: 'bold' },
      4: { cellWidth: 55 },
      5: { cellWidth: 42, textColor: [4, 120, 87] },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 1) {
        const val = String(data.cell.raw || '');
        if (val === 'RED') {
          data.cell.styles.fillColor = [254, 226, 226];
          data.cell.styles.textColor = [153, 27, 27];
        } else if (val === 'YELLOW') {
          data.cell.styles.fillColor = [254, 243, 199];
          data.cell.styles.textColor = [146, 64, 14];
        }
      }
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 18) + 6;

  // ---------------------------------------------------------------------------
  // 8. TIMELINE SEGREGATION LOG (EXACT COLOR-CODED SEGMENTS)
  // ---------------------------------------------------------------------------
  if (payload.timelineSegments.length > 0) {
    y = ensureSpace(doc, y, 30);
    y = drawSectionHeading(
      doc,
      'TIMELINE SEGREGATION INTERVALS',
      `${payload.timelineSegments.length} recorded timeline segment${payload.timelineSegments.length === 1 ? '' : 's'}`,
      margin,
      y,
      contentW
    );

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      tableWidth: contentW,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.5,
        cellPadding: 1.9,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
        valign: 'top',
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.5,
      },
      head: [['Window', 'Dur.', 'Status', 'Step', 'Headline / Observation']],
      body: payload.timelineSegments.map((seg) => [
        `${seg.startTime.toFixed(1)}s - ${seg.endTime.toFixed(1)}s`,
        formatSec(Math.max(0.1, seg.endTime - seg.startTime)),
        sanitizePdfText(seg.color),
        `${seg.finding?.stepNumber || 1}. ${sanitizePdfText(seg.finding?.stepName || '')}`,
        `${sanitizePdfText(seg.finding?.mistakeHeadline || '')}${
          seg.finding?.exactObservation ? `\n${sanitizePdfText(seg.finding.exactObservation)}` : ''
        }`,
      ]),
      columnStyles: {
        0: { cellWidth: 26, fontStyle: 'bold' },
        1: { cellWidth: 14, halign: 'right' },
        2: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
        3: { cellWidth: 38 },
        4: { cellWidth: 90 },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 2) {
          const val = String(data.cell.raw || '');
          if (val === 'GREEN') {
            data.cell.styles.fillColor = [209, 250, 229];
            data.cell.styles.textColor = [6, 95, 70];
          } else if (val === 'YELLOW') {
            data.cell.styles.fillColor = [254, 243, 199];
            data.cell.styles.textColor = [146, 64, 14];
          } else if (val === 'RED') {
            data.cell.styles.fillColor = [254, 226, 226];
            data.cell.styles.textColor = [153, 27, 27];
          } else {
            data.cell.styles.fillColor = [226, 232, 240];
            data.cell.styles.textColor = [51, 65, 85];
          }
        }
      },
    });
  }

  // ---------------------------------------------------------------------------
  // 9. RUNNING FOOTER WITH LOGO & PAGE NUMBERS ON ALL PAGES
  // ---------------------------------------------------------------------------
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

    let footerTextX = margin;
    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, logoFormat, margin, pageHeight - 10.2, 4.5, 4.5);
        footerTextX = margin + 6;
      } catch {
        footerTextX = margin;
      }
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'NVA-Monitoring system | Process Compliance, Ergonomics & Cycle Time Report',
      footerTextX,
      pageHeight - 7.3
    );
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - margin, pageHeight - 7.3, { align: 'right' });
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  doc.save(`NVA-Monitoring-Report-${dateStamp}.pdf`);
}
