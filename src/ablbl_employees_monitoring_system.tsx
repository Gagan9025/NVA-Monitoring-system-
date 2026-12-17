import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import logoImg from './assets/logo.png';
import { downloadMonitoringPdfReport } from './pdfReportExporter';
import {
  Play,
  Pause,
  RotateCcw,
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  Crosshair,
  ShieldCheck,
  Sun,
  Hand,
  Activity,
  FileText,
  Video,
  Sliders,
  ArrowRight,
  ArrowLeft,
  BarChart3,
  Clock,
  Layers,
  Download,
  KeyRound,
  X,
} from 'lucide-react';

// ============================================================================
// 1. STATUS THEMES & STANDARD OPERATING PROCEDURE (SOP) DEFINITION
// ============================================================================

const STATUS_THEMES = {
  GREEN: {
    key: 'GREEN',
    title: 'MATCH — Approved Standard',
    short: 'OK',
    badge: 'bg-emerald-500 text-slate-950 font-extrabold',
    border: 'border-emerald-500',
    bgSoft: 'bg-emerald-500/10',
    text: 'text-emerald-400',
    timelineBar: 'bg-emerald-500 hover:bg-emerald-400',
    dot: 'bg-emerald-500',
  },
  YELLOW: {
    key: 'YELLOW',
    title: 'DATA MISMATCH — Minor Deviation',
    short: 'MISMATCH',
    badge: 'bg-amber-400 text-slate-950 font-extrabold',
    border: 'border-amber-400',
    bgSoft: 'bg-amber-400/10',
    text: 'text-amber-300',
    timelineBar: 'bg-amber-400 hover:bg-amber-300',
    dot: 'bg-amber-400',
  },
  RED: {
    key: 'RED',
    title: 'DATA MISMATCH — Confirmed Violation',
    short: 'MISMATCH',
    badge: 'bg-rose-600 text-white font-extrabold',
    border: 'border-rose-500',
    bgSoft: 'bg-rose-600/15',
    text: 'text-rose-400',
    timelineBar: 'bg-rose-600 hover:bg-rose-500',
    dot: 'bg-rose-600',
  },
  GREY: {
    key: 'GREY',
    title: 'UNABLE TO ASSESS — Low Visibility',
    short: 'UNCLEAR',
    badge: 'bg-slate-600 text-white font-extrabold',
    border: 'border-slate-500',
    bgSoft: 'bg-slate-700/30',
    text: 'text-slate-300',
    timelineBar: 'bg-slate-500 hover:bg-slate-400',
    dot: 'bg-slate-500',
  },
};

const PROCESS_STEPS = [
  {
    stepNumber: 1,
    stepName: 'Picking Fabric & Tag Check',
    trainerStart: 0,
    trainerEnd: 7,
    expectedAction: 'Pick fabric from Bin A with two hands (valid supporting work) and inspect collar/care tag under task lamp.',
    toolsRequired: 'Inspection Lamp, Anti-Static Gloves',
  },
  {
    stepNumber: 2,
    stepName: 'Stitching & Seam Alignment',
    trainerStart: 7,
    trainerEnd: 14,
    expectedAction: 'Perform steady garment stitching and seam alignment on grid datum without dropping fabric.',
    toolsRequired: 'Calibrated Grid Table, Seam Gauge',
  },
  {
    stepNumber: 3,
    stepName: 'Final Folding & Pressing',
    trainerStart: 14,
    trainerEnd: 21,
    expectedAction: 'Use folding board for symmetric folds, apply 2-second thermal press, and stack in QC Tray without dropping.',
    toolsRequired: 'Folding Board, Low-Temp Press Pad',
  },
];

const WORK_PROCESS_CONDITIONS = {
  STITCHING: {
    activityType: 'Stitching',
    workValidity: 'VALID',
    workSegregation: 'VA',
    ruleText: 'Valid Work (Value-Added VA) — Direct garment stitching transformation.',
  },
  PICKING_FABRIC: {
    activityType: 'Picking Fabric',
    workValidity: 'VALID',
    workSegregation: 'NVAR',
    ruleText: 'Valid Supporting Work (NVAR) — Necessary fabric pickup & positioning.',
  },
  GARMENT_ALIGNMENT: {
    activityType: 'Garment Alignment & Folding',
    workValidity: 'VALID',
    workSegregation: 'VA',
    ruleText: 'Valid Work (Value-Added VA) — Controlled garment alignment & finishing.',
  },
  DROPPING_GARMENT: {
    activityType: 'Dropping Garment',
    workValidity: 'NOT_NEEDED',
    workSegregation: 'NVA',
    ruleText: 'Not Needed Work (NVA Waste) — Dropped garment, slip or unnecessary re-pick.',
  },
  PROCESS_DEVIATION: {
    activityType: 'Mishandling / Deviation',
    workValidity: 'NOT_NEEDED',
    workSegregation: 'NVA',
    ruleText: 'Not Needed Work (NVA Waste) — Unnecessary motion, creasing or visibility block.',
  },
};

// ============================================================================
// 2. CLIENT-SIDE COMPUTER VISION FRAME COMPARATOR (WORKS OFFLINE / NO API KEY)
// ============================================================================

const CV_W = 160;
const CV_H = 90;
const GRID_COLS = 5;
const GRID_ROWS = 3;

function extractFrameMetrics(canvas, video) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, CV_W, CV_H);
  const { data } = ctx.getImageData(0, 0, CV_W, CV_H);
  const totalPixels = CV_W * CV_H;
  const luma = new Float32Array(totalPixels);
  const chroma = new Float32Array(totalPixels);
  const hist = new Float32Array(64); // 4x4x4 RGB color signature

  let sum = 0;
  let darkPx = 0;
  let brightPx = 0;
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    luma[i] = y;
    chroma[i] = (r - b) * 0.5 + (g - (r + b) * 0.5) * 0.5;
    sum += y;
    if (y < 20) darkPx++;
    if (y > 242) brightPx++;

    const bin = ((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6);
    hist[bin] += 1 / totalPixels;
  }

  const mean = sum / totalPixels;
  let varSum = 0;
  let edgeSum = 0;
  for (let y = 1; y < CV_H - 1; y++) {
    for (let x = 1; x < CV_W - 1; x++) {
      const idx = y * CV_W + x;
      const d = luma[idx] - mean;
      varSum += d * d;
      edgeSum +=
        Math.abs(luma[idx + 1] - luma[idx - 1]) +
        Math.abs(luma[idx + CV_W] - luma[idx - CV_W]);
    }
  }
  const innerCount = (CV_W - 2) * (CV_H - 2);
  const stdDev = Math.sqrt(varSum / innerCount);
  const meanEdge = edgeSum / (innerCount * 2);

  return {
    luma,
    chroma,
    hist,
    mean,
    stdDev,
    meanEdge,
    darkRatio: darkPx / totalPixels,
    brightRatio: brightPx / totalPixels,
  };
}

function computeSceneCompatibility(tr, emp) {
  // Color histogram intersection (0..1)
  let histIntersection = 0;
  for (let i = 0; i < 64; i++) {
    histIntersection += Math.min(tr.hist[i], emp.hist[i]);
  }

  // Coarse 4x3 layout correlation
  const cols = 4;
  const rows = 3;
  const trBlocks = [];
  const empBlocks = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * CV_W) / cols);
      const x1 = Math.floor(((c + 1) * CV_W) / cols);
      const y0 = Math.floor((r * CV_H) / rows);
      const y1 = Math.floor(((r + 1) * CV_H) / rows);
      let ts = 0;
      let es = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = y * CV_W + x;
          ts += tr.luma[idx] - tr.mean;
          es += emp.luma[idx] - emp.mean;
          n++;
        }
      }
      trBlocks.push(ts / Math.max(1, n));
      empBlocks.push(es / Math.max(1, n));
    }
  }

  let dot = 0;
  let trNorm = 0;
  let empNorm = 0;
  for (let i = 0; i < trBlocks.length; i++) {
    dot += trBlocks[i] * empBlocks[i];
    trNorm += trBlocks[i] * trBlocks[i];
    empNorm += empBlocks[i] * empBlocks[i];
  }
  const layoutCorr = trNorm > 1 && empNorm > 1 ? dot / Math.sqrt(trNorm * empNorm) : 0;

  return { histIntersection, layoutCorr };
}

function detectHandHalf(cur, prev, ref, xStart, xEnd) {
  const yStart = Math.floor(CV_H * 0.16);
  const yEnd = Math.floor(CV_H * 0.94);

  let sumW = 0;
  let sumX = 0;
  let sumY = 0;
  let motionSum = 0;
  let pxCount = 0;
  const pts = [];

  for (let y = yStart; y < yEnd; y++) {
    for (let x = xStart; x < xEnd; x++) {
      const idx = y * CV_W + x;
      const edge =
        (Math.abs(cur.luma[idx + 1] - cur.luma[idx - 1]) +
          Math.abs(cur.luma[idx + CV_W] - cur.luma[idx - CV_W])) /
        510;
      const motion = prev ? Math.abs(cur.luma[idx] - prev[idx]) / 255 : 0;
      const refDiff = ref
        ? Math.abs((cur.luma[idx] - cur.mean) - (ref.luma[idx] - ref.mean)) / 255
        : 0;

      motionSum += motion;
      pxCount++;

      const weight =
        motion > 0.045
          ? motion * 5.0 + edge * 0.8
          : edge > 0.08 || refDiff > 0.12
            ? edge * 0.65 + refDiff * 0.85
            : 0;

      if (weight > 0.05) {
        sumW += weight;
        sumX += x * weight;
        sumY += y * weight;
        pts.push({ x, y, weight });
      }
    }
  }

  const defaultX = ((xStart + xEnd) / 2 / CV_W) * 100;
  const defaultY = 58;

  if (sumW <= 0.01) {
    return {
      xPct: Math.round(defaultX),
      yPct: defaultY,
      speedPct: 0,
      active: false,
      box: { x: Math.max(4, defaultX - 10), y: defaultY - 12, w: 20, h: 24 },
    };
  }

  const cx = sumX / sumW;
  const cy = sumY / sumW;

  let varX = 0;
  let varY = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const dx = p.x - cx;
    const dy = p.y - cy;
    varX += p.weight * dx * dx;
    varY += p.weight * dy * dy;
  }

  const sigmaXPct = (Math.sqrt(varX / sumW) / CV_W) * 100;
  const sigmaYPct = (Math.sqrt(varY / sumW) / CV_H) * 100;

  const xPct = Math.round(Math.max(6, Math.min(94, (cx / CV_W) * 100)));
  const yPct = Math.round(Math.max(18, Math.min(90, (cy / CV_H) * 100)));
  const wPct = Math.round(Math.max(12, Math.min(26, sigmaXPct * 2.1)));
  const hPct = Math.round(Math.max(15, Math.min(30, sigmaYPct * 2.1)));

  const avgMotion = pxCount > 0 ? motionSum / pxCount : 0;
  const speedPct = prev ? Math.min(100, Math.round(avgMotion * 520)) : 0;

  return {
    xPct,
    yPct,
    speedPct,
    active: prev ? speedPct >= 10 : true,
    box: {
      x: Math.round(Math.max(3, Math.min(96 - wPct, xPct - wPct / 2))),
      y: Math.round(Math.max(8, Math.min(90 - hPct, yPct - hPct / 2))),
      w: wPct,
      h: hPct,
    },
  };
}

function computeZoneHotspotBox(tr, emp, prevEmpLuma, zoneKey, label) {
  let xMin = 2;
  let xMax = CV_W - 2;
  let yMin = 6;
  let yMax = CV_H - 4;

  if (zoneKey === 'BODY') {
    xMin = Math.floor(CV_W * 0.22);
    xMax = Math.floor(CV_W * 0.78);
    yMin = 4;
    yMax = Math.floor(CV_H * 0.56);
  } else if (zoneKey === 'FABRIC') {
    xMin = Math.floor(CV_W * 0.16);
    xMax = Math.floor(CV_W * 0.84);
    yMin = Math.floor(CV_H * 0.44);
    yMax = CV_H - 3;
  }

  let sumW = 0;
  let sumX = 0;
  let sumY = 0;
  const pts = [];

  for (let y = yMin; y < yMax; y++) {
    for (let x = xMin; x < xMax; x++) {
      const idx = y * CV_W + x;
      const lumaDiff = Math.abs((tr.luma[idx] - tr.mean) - (emp.luma[idx] - emp.mean)) / 255;
      const empEdge =
        (Math.abs(emp.luma[idx + 1] - emp.luma[idx - 1]) +
          Math.abs(emp.luma[idx + CV_W] - emp.luma[idx - CV_W])) /
        510;
      const trEdge =
        (Math.abs(tr.luma[idx + 1] - tr.luma[idx - 1]) +
          Math.abs(tr.luma[idx + CV_W] - tr.luma[idx - CV_W])) /
        510;
      const motion = prevEmpLuma ? Math.abs(emp.luma[idx] - prevEmpLuma[idx]) / 255 : 0;
      const weight = lumaDiff * 1.3 + Math.abs(empEdge - trEdge) * 1.9 + motion * 1.1;

      if (weight > 0.22) {
        sumW += weight;
        sumX += x * weight;
        sumY += y * weight;
        pts.push({ x, y, weight });
      }
    }
  }

  if (sumW <= 0.05) {
    return { x: 26, y: 42, w: 32, h: 28, label };
  }

  const cx = sumX / sumW;
  const cy = sumY / sumW;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    varX += p.weight * (p.x - cx) * (p.x - cx);
    varY += p.weight * (p.y - cy) * (p.y - cy);
  }
  const wPct = Math.round(Math.max(16, Math.min(36, (Math.sqrt(varX / sumW) / CV_W) * 210)));
  const hPct = Math.round(Math.max(18, Math.min(36, (Math.sqrt(varY / sumW) / CV_H) * 210)));
  const cxPct = (cx / CV_W) * 100;
  const cyPct = (cy / CV_H) * 100;

  return {
    x: Math.round(Math.max(3, Math.min(96 - wPct, cxPct - wPct / 2))),
    y: Math.round(Math.max(6, Math.min(88 - hPct, cyPct - hPct / 2))),
    w: wPct,
    h: hPct,
    label: `${label} (${Math.round(cxPct)}%, ${Math.round(cyPct)}%)`,
  };
}

function evaluateUploadedVideoFrames(
  trCanvas,
  empCanvas,
  trVid,
  empVid,
  sampledSec,
  durationSec,
  prevEmpLuma,
  prevTrLuma,
  prevHandCoords
) {
  const tr = extractFrameMetrics(trCanvas, trVid);
  const emp = extractFrameMetrics(empCanvas, empVid);

  const safeDur = Math.max(durationSec || 24, 0.1);
  const progress = Math.max(0, Math.min(0.999, sampledSec / safeDur));
  const stepIndex = Math.min(PROCESS_STEPS.length - 1, Math.floor(progress * PROCESS_STEPS.length));
  const activeStep = PROCESS_STEPS[stepIndex];

  const lightingLux = Math.round(280 + (emp.mean / 255) * 320);

  // 1. Video Visibility & Camera Working Condition Check
  if (emp.mean < 24 || emp.darkRatio > 0.72 || emp.mean > 232 || emp.brightRatio > 0.48 || emp.stdDev < 10) {
    const reason =
      emp.mean < 24 || emp.darkRatio > 0.72
        ? 'Insufficient workstation lighting (dark camera feed)'
        : emp.mean > 232 || emp.brightRatio > 0.48
          ? 'Excessive glare or overexposed video feed'
          : 'Camera obstructed or frozen low-contrast frame';
    return {
      nextEmpLuma: emp.luma,
      nextTrLuma: tr.luma,
      nextHandCoords: prevHandCoords || null,
      finding: {
        stepNumber: activeStep.stepNumber,
        stepName: activeStep.stepName,
        trainerTime: trVid.currentTime,
        employeeTime: sampledSec,
        color: 'GREY',
        confidence: 0.45,
        workActivity: {
          ...WORK_PROCESS_CONDITIONS.PROCESS_DEVIATION,
          activityType: 'Visibility / Idle Delay',
        },
        mistakeHeadline: 'UNABLE TO ASSESS — Video Visibility Issue',
        mismatchPoints: [
          `Video Visibility: Poor working condition — ${reason}.`,
          'Please adjust task lighting or clear camera obstruction to resume monitoring.',
        ],
        exactObservation: `Video visibility is impaired: ${reason}.`,
        expectedAction: activeStep.expectedAction,
        actualAction: reason,
        pointerBox: { x: 20, y: 20, w: 60, h: 56, label: 'VISIBILITY: Check Lighting / Lens' },
        workingConditions: {
          lighting: emp.mean < 24 ? 'Poor — Too Dark' : 'Poor — Glare / Blocked',
          ergonomics: 'Cannot Verify',
          safety: 'Visibility Check Needed',
        },
      },
    };
  }

  const isBlurry = emp.meanEdge < 6.0;
  const visibilityCondition = isBlurry
    ? `Fair (${lightingLux} lux • Soft Focus)`
    : `Good Working Condition (${lightingLux} lux • Clear)`;
  const visibilitySentence = isBlurry
    ? `Video Visibility: Fair working condition (${lightingLux} lux), slight camera blur detected.`
    : `Video Visibility: In good working condition (${lightingLux} lux, sharp & clear feed).`;

  // 2. Scene / Video Compatibility Check (detects completely unrelated/different videos)
  const { histIntersection, layoutCorr } = computeSceneCompatibility(tr, emp);
  const isUnrelatedVideo =
    (histIntersection < 0.34 && layoutCorr < 0.28) || histIntersection < 0.22;

  if (isUnrelatedVideo) {
    return {
      nextEmpLuma: emp.luma,
      nextTrLuma: tr.luma,
      nextHandCoords: prevHandCoords || null,
      finding: {
        stepNumber: activeStep.stepNumber,
        stepName: activeStep.stepName,
        trainerTime: trVid.currentTime,
        employeeTime: sampledSec,
        color: 'RED',
        confidence: 0.94,
        workActivity: {
          ...WORK_PROCESS_CONDITIONS.PROCESS_DEVIATION,
          activityType: 'Wrong Scene / Video Mismatch',
        },
        mistakeHeadline: 'VIDEO MISMATCH — Unrelated Video or Wrong Scene',
        mismatchPoints: [
          'Video Mismatch: The Employee video does not match the Trainer workstation or task.',
          visibilitySentence,
          'Please upload an Employee video captured from the matching workstation and process.',
        ],
        exactObservation:
          'There is a video mismatch: uploaded Employee video shows a different scene/task than Trainer reference.',
        expectedAction: 'Employee performance video from the same workstation setup as Trainer reference.',
        actualAction: 'Different scene, background, or unrelated video content detected.',
        pointerBox: {
          x: 14,
          y: 18,
          w: 72,
          h: 62,
          label: 'VIDEO MISMATCH: Different Scene',
        },
        mismatchCategory: 'Video / Scene Mismatch',
        identifiedMismatches: [
          {
            category: 'Video Mismatch',
            area: 'Full Frame',
            detail: 'Uploaded Employee video shows a different scene/task than the Trainer reference.',
            severity: 'RED',
          },
          {
            category: 'Video Visibility',
            area: 'Camera Feed',
            detail: visibilityCondition,
            severity: isBlurry ? 'YELLOW' : 'GREEN',
          },
        ],
        workingConditions: {
          lighting: visibilityCondition,
          ergonomics: 'Scene Mismatch',
          safety: 'Invalid Video Pair',
        },
      },
    };
  }

  // 3. Spatial Grid Comparison + Motion Energy Analysis
  const cellW = CV_W / GRID_COLS;
  const cellH = CV_H / GRID_ROWS;
  const cellGrid = Array.from({ length: GRID_ROWS }, () => new Array(GRID_COLS).fill(0));
  const empEdgeGrid = Array.from({ length: GRID_ROWS }, () => new Array(GRID_COLS).fill(0));
  const trEdgeGrid = Array.from({ length: GRID_ROWS }, () => new Array(GRID_COLS).fill(0));
  const motionGrid = Array.from({ length: GRID_ROWS }, () => new Array(GRID_COLS).fill(0));

  let totalScore = 0;
  let totalMotion = 0;

  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const x0 = Math.floor(col * cellW);
      const x1 = Math.floor((col + 1) * cellW);
      const y0 = Math.floor(row * cellH);
      const y1 = Math.floor((row + 1) * cellH);

      let lumaDiffSum = 0;
      let edgeDiffSum = 0;
      let chromaDiffSum = 0;
      let empEdgeAcc = 0;
      let trEdgeAcc = 0;
      let motionAcc = 0;
      let count = 0;

      for (let y = Math.max(1, y0); y < Math.min(CV_H - 1, y1); y++) {
        for (let x = Math.max(1, x0); x < Math.min(CV_W - 1, x1); x++) {
          const idx = y * CV_W + x;
          const trNorm = tr.luma[idx] - tr.mean;
          const empNorm = emp.luma[idx] - emp.mean;
          lumaDiffSum += Math.abs(trNorm - empNorm) / 255;

          const trEdge =
            Math.abs(tr.luma[idx + 1] - tr.luma[idx - 1]) +
            Math.abs(tr.luma[idx + CV_W] - tr.luma[idx - CV_W]);
          const empEdge =
            Math.abs(emp.luma[idx + 1] - emp.luma[idx - 1]) +
            Math.abs(emp.luma[idx + CV_W] - emp.luma[idx - CV_W]);
          edgeDiffSum += Math.abs(trEdge - empEdge) / 510;
          trEdgeAcc += trEdge / 510;
          empEdgeAcc += empEdge / 510;

          chromaDiffSum += Math.abs(tr.chroma[idx] - emp.chroma[idx]) / 255;
          if (prevEmpLuma) {
            motionAcc += Math.abs(emp.luma[idx] - prevEmpLuma[idx]) / 255;
          }
          count++;
        }
      }

      const avgLumaDiff = count > 0 ? lumaDiffSum / count : 0;
      const avgEdgeDiff = count > 0 ? edgeDiffSum / count : 0;
      const avgChromaDiff = count > 0 ? chromaDiffSum / count : 0;
      const score = Math.min(1, avgLumaDiff * 1.45 + avgEdgeDiff * 1.85 + avgChromaDiff * 0.7);

      cellGrid[row][col] = score;
      trEdgeGrid[row][col] = count > 0 ? trEdgeAcc / count : 0;
      empEdgeGrid[row][col] = count > 0 ? empEdgeAcc / count : 0;
      const mVal = count > 0 ? motionAcc / count : 0;
      motionGrid[row][col] = mVal;
      totalMotion += mVal;
      totalScore += score;
    }
  }

  // 4. Functional Zone Analysis: Body Language, Hand Movement, Fabric Handling
  // Body Language (Upper-center torso/head/shoulders: row 0 cols 1..3 + row 1 col 2)
  const bodyScore =
    (cellGrid[0][1] + cellGrid[0][2] * 1.2 + cellGrid[0][3] + cellGrid[1][2] * 0.8) / 4;
  const shoulderAsymmetry = Math.abs(empEdgeGrid[0][1] - empEdgeGrid[0][3]);

  // Hand Movement (Exact pixel-level Left & Right hand tracking + Trainer drift vectors)
  const halfMid = Math.floor(CV_W / 2);
  const trLeftHand = detectHandHalf(tr, prevTrLuma, null, 2, halfMid - 2);
  const trRightHand = detectHandHalf(tr, prevTrLuma, null, halfMid + 2, CV_W - 2);
  const empLeftHand = detectHandHalf(emp, prevEmpLuma, tr, 2, halfMid - 2);
  const empRightHand = detectHandHalf(emp, prevEmpLuma, tr, halfMid + 2, CV_W - 2);

  const leftDriftX = empLeftHand.xPct - trLeftHand.xPct;
  const leftDriftY = empLeftHand.yPct - trLeftHand.yPct;
  const leftDriftDist = Math.round(Math.hypot(leftDriftX, leftDriftY));

  const rightDriftX = empRightHand.xPct - trRightHand.xPct;
  const rightDriftY = empRightHand.yPct - trRightHand.yPct;
  const rightDriftDist = Math.round(Math.hypot(rightDriftX, rightDriftY));

  const leftHandScore = (cellGrid[1][0] + cellGrid[1][1] + cellGrid[2][0]) / 3;
  const rightHandScore = (cellGrid[1][3] + cellGrid[1][4] + cellGrid[2][4]) / 3;
  const handScore = Math.max(leftHandScore, rightHandScore) * 0.65 + ((leftHandScore + rightHandScore) / 2) * 0.35;
  const handAsymmetry = Math.abs(leftHandScore - rightHandScore);
  const avgMotion = totalMotion / (GRID_COLS * GRID_ROWS);
  const isRushedHands = prevEmpLuma && avgMotion > 0.14;
  const isSlowHands = prevEmpLuma && avgMotion < 0.018;

  const speedDiffPct = Math.abs(empLeftHand.speedPct - empRightHand.speedPct);
  const symmetryPct = Math.max(0, Math.min(100, Math.round(100 - speedDiffPct * 0.7 - handAsymmetry * 95)));
  const paceLabel = isRushedHands
    ? 'Rushed / Jerky'
    : isSlowHands
      ? 'Slow / Hesitant'
      : 'Steady SOP Rhythm';

  const leftStatus = !empLeftHand.active && prevEmpLuma
    ? 'Idle'
    : leftDriftDist >= 16 || leftHandScore >= 0.34
      ? 'Off-Path'
      : leftDriftDist >= 9 || leftHandScore >= 0.22
        ? 'Minor Drift'
        : 'Aligned';

  const rightStatus = !empRightHand.active && prevEmpLuma
    ? 'Idle'
    : rightDriftDist >= 16 || rightHandScore >= 0.34
      ? 'Off-Path'
      : rightDriftDist >= 9 || rightHandScore >= 0.22
        ? 'Minor Drift'
        : 'Aligned';

  const dominantHandSide =
    leftHandScore > rightHandScore + 0.04 || leftDriftDist > rightDriftDist + 4
      ? 'Left'
      : rightHandScore > leftHandScore + 0.04 || rightDriftDist > leftDriftDist + 4
        ? 'Right'
        : 'Both';

  const activeHandTarget = dominantHandSide === 'Right' ? empRightHand : empLeftHand;
  const activeHandDriftX = dominantHandSide === 'Right' ? rightDriftX : leftDriftX;
  const activeHandDriftY = dominantHandSide === 'Right' ? rightDriftY : leftDriftY;
  const formatDelta = (n) => `${n >= 0 ? '+' : ''}${n}%`;

  const handTelemetry = {
    left: {
      xPct: empLeftHand.xPct,
      yPct: empLeftHand.yPct,
      trainerXPct: trLeftHand.xPct,
      trainerYPct: trLeftHand.yPct,
      driftX: leftDriftX,
      driftY: leftDriftY,
      driftDist: leftDriftDist,
      speedPct: empLeftHand.speedPct,
      status: leftStatus,
    },
    right: {
      xPct: empRightHand.xPct,
      yPct: empRightHand.yPct,
      trainerXPct: trRightHand.xPct,
      trainerYPct: trRightHand.yPct,
      driftX: rightDriftX,
      driftY: rightDriftY,
      driftDist: rightDriftDist,
      speedPct: empRightHand.speedPct,
      status: rightStatus,
    },
    symmetryPct,
    paceLabel,
    dominantDriftSide:
      dominantHandSide === 'Left' ? 'Left Hand' : dominantHandSide === 'Right' ? 'Right Hand' : 'Balanced',
    captureSummary: `L (${empLeftHand.xPct}%,${empLeftHand.yPct}%) ${leftStatus} [${formatDelta(leftDriftX)}X,${formatDelta(leftDriftY)}Y] | R (${empRightHand.xPct}%,${empRightHand.yPct}%) ${rightStatus} [${formatDelta(rightDriftX)}X,${formatDelta(rightDriftY)}Y] | Sym ${symmetryPct}%`,
  };

  // Fabric Handling (Lower workbench / folding & alignment area: row 2 cols 1..3 + row 1 col 2)
  const fabricScore =
    (cellGrid[2][1] + cellGrid[2][2] * 1.3 + cellGrid[2][3] + cellGrid[1][2] * 0.7) / 4;
  const fabricWrinkleDelta =
    empEdgeGrid[2][2] + empEdgeGrid[2][1] - (trEdgeGrid[2][2] + trEdgeGrid[2][1]);

  const handBoxLabel = `${dominantHandSide === 'Right' ? 'R-HAND' : 'L-HAND'}: ${formatDelta(activeHandDriftX)}X, ${formatDelta(activeHandDriftY)}Y`;
  const fabricHotspot = computeZoneHotspotBox(tr, emp, prevEmpLuma, 'FABRIC', 'FABRIC ZONE');
  const bodyHotspot = computeZoneHotspotBox(tr, emp, prevEmpLuma, 'BODY', 'POSTURE ZONE');

  const categories = [
    {
      key: 'HAND',
      label: 'Hand Movement',
      area:
        dominantHandSide === 'Right'
          ? `Right Hand (${empRightHand.xPct}%, ${empRightHand.yPct}%)`
          : `Left Hand (${empLeftHand.xPct}%, ${empLeftHand.yPct}%)`,
      score: handScore,
      box: {
        ...activeHandTarget.box,
        label: handBoxLabel,
      },
      issue:
        handAsymmetry > 0.14
          ? `Hand Movement: Asymmetric handling — ${dominantHandSide} hand drifted ${formatDelta(activeHandDriftX)} X, ${formatDelta(activeHandDriftY)} Y (Symmetry ${symmetryPct}%).`
          : isRushedHands
            ? `Hand Movement: Rushed/jerky pace (L ${empLeftHand.speedPct}%, R ${empRightHand.speedPct}%) vs Trainer rhythm.`
            : `Hand Movement: ${dominantHandSide} hand at (${activeHandTarget.xPct}%, ${activeHandTarget.yPct}%) diverges by ${formatDelta(activeHandDriftX)} X, ${formatDelta(activeHandDriftY)} Y from Trainer.`,
      ok: `Hand Movement: Two-hand coordination aligned (Symmetry ${symmetryPct}%, ${paceLabel}).`,
    },
    {
      key: 'FABRIC',
      label: 'Fabric Handling',
      area: `Workbench (${Math.round(fabricHotspot.x + fabricHotspot.w / 2)}%, ${Math.round(fabricHotspot.y + fabricHotspot.h / 2)}%)`,
      score: fabricScore,
      box: fabricHotspot,
      issue:
        fabricWrinkleDelta > 0.03
          ? 'Fabric Handling: Garment appears bunched or creased; needs smooth spreading on table.'
          : 'Fabric Handling: Garment placement/fold edge is misaligned from workbench datum.',
      ok: 'Fabric Handling: Garment spread, tension, and datum alignment match SOP.',
    },
    {
      key: 'BODY',
      label: 'Body Language',
      area: 'Upper Torso & Shoulders',
      score: bodyScore,
      box: bodyHotspot,
      issue:
        shoulderAsymmetry > 0.04
          ? 'Body Language: Uneven shoulder tilt / sideways lean compared to upright reference posture.'
          : 'Body Language: Upper-body posture and torso stance shifted away from ergonomic center.',
      ok: 'Body Language: Upright, balanced workstation posture verified.',
    },
  ];

  categories.sort((a, b) => b.score - a.score);
  const primary = categories[0];
  const secondary = categories[1];

  const allScores = cellGrid.flat().sort((a, b) => b - a);
  const top3Mean = (allScores[0] + allScores[1] + allScores[2]) / 3;
  const meanScore = totalScore / (GRID_COLS * GRID_ROWS);
  const combinedScore = Math.min(1, meanScore * 0.4 + top3Mean * 0.6);

  // 5. Work Process Activity Segregation:
  //    - Stitching -> Valid Work (VA)
  //    - Picking Fabric -> Valid Supporting Work (NVAR)
  //    - Dropping Garment / Mishandling -> Not Needed Work (NVA Waste)
  const lowerRowMotion = (motionGrid[2][1] + motionGrid[2][2] + motionGrid[2][3]) / 3;
  const centerEdgeDrop =
    trEdgeGrid[1][2] + trEdgeGrid[2][2] - (empEdgeGrid[1][2] + empEdgeGrid[2][2]);
  const leftDropY = prevHandCoords ? empLeftHand.yPct - prevHandCoords.leftY : 0;
  const rightDropY = prevHandCoords ? empRightHand.yPct - prevHandCoords.rightY : 0;
  const isDownwardDrop =
    (leftDropY >= 10 && empLeftHand.yPct >= 66) ||
    (rightDropY >= 10 && empRightHand.yPct >= 66);
  const isLowerSurgeMismatch = lowerRowMotion > 0.095 && fabricScore >= 0.34;
  const isGarmentDrop =
    combinedScore >= 0.34 &&
    (isDownwardDrop || isLowerSurgeMismatch || (fabricScore >= 0.42 && centerEdgeDrop > 0.03));

  const isPickingMotion =
    !isGarmentDrop &&
    (activeStep.stepNumber === 1 ||
      empLeftHand.xPct < 24 ||
      empRightHand.xPct > 76 ||
      (prevHandCoords && (leftDropY <= -6 || rightDropY <= -6)));

  const isStitchingMotion =
    !isGarmentDrop &&
    !isPickingMotion &&
    (activeStep.stepNumber === 2 ||
      (empLeftHand.xPct >= 22 &&
        empRightHand.xPct <= 78 &&
        empLeftHand.yPct >= 38 &&
        empRightHand.yPct <= 78));

  let workActivity;
  if (isGarmentDrop) {
    workActivity = WORK_PROCESS_CONDITIONS.DROPPING_GARMENT;
  } else if (combinedScore >= 0.38) {
    workActivity = WORK_PROCESS_CONDITIONS.PROCESS_DEVIATION;
  } else if (isPickingMotion) {
    workActivity = WORK_PROCESS_CONDITIONS.PICKING_FABRIC;
  } else if (isStitchingMotion) {
    workActivity =
      combinedScore >= 0.24
        ? { ...WORK_PROCESS_CONDITIONS.STITCHING, workSegregation: 'NVAR' }
        : WORK_PROCESS_CONDITIONS.STITCHING;
  } else {
    workActivity =
      combinedScore >= 0.24
        ? { ...WORK_PROCESS_CONDITIONS.GARMENT_ALIGNMENT, workSegregation: 'NVAR' }
        : WORK_PROCESS_CONDITIONS.GARMENT_ALIGNMENT;
  }

  const nextHandCoords = { leftY: empLeftHand.yPct, rightY: empRightHand.yPct };

  // Build concise, informative points covering Work Activity, Fabric, Hands, Body & Visibility
  const points = [`Work Process: ${workActivity.activityType} — ${workActivity.ruleText}`];
  const identifiedMismatches = [];
  for (const cat of categories) {
    if (cat.score >= 0.24) {
      points.push(cat.issue);
      identifiedMismatches.push({
        category: cat.label,
        area: cat.area,
        detail: cat.issue.replace(`${cat.label}: `, ''),
        deltaPct: Math.round(cat.score * 100),
        severity: cat.score >= 0.38 ? 'RED' : 'YELLOW',
      });
    } else {
      points.push(cat.ok);
    }
  }
  points.push(visibilitySentence);

  if (isGarmentDrop) {
    const dropBox = computeZoneHotspotBox(tr, emp, prevEmpLuma, 'FABRIC', 'GARMENT DROP');
    return {
      nextEmpLuma: emp.luma,
      nextTrLuma: tr.luma,
      nextHandCoords,
      finding: {
        stepNumber: activeStep.stepNumber,
        stepName: activeStep.stepName,
        trainerTime: trVid.currentTime,
        employeeTime: sampledSec,
        color: 'RED',
        confidence: Number(Math.min(0.97, 0.86 + (combinedScore - 0.34) * 0.28).toFixed(2)),
        mistakeHeadline: 'NOT NEEDED (NVA) — Dropping Garment Detected',
        mismatchPoints: points,
        mismatchCategory: 'Dropping Garment (Not Needed Work)',
        identifiedMismatches: [
          {
            category: 'Dropping Garment',
            area: dropBox.label,
            detail:
              'Garment slipped or dropped out of controlled handling zone; causes unnecessary re-picking waste (NVA).',
            deltaPct: Math.round(Math.max(fabricScore, combinedScore) * 100),
            severity: 'RED',
          },
          ...identifiedMismatches,
        ],
        exactObservation:
          'Dropping the garment detected — not needed work (NVA waste); operator must maintain continuous two-hand fabric control.',
        expectedAction: activeStep.expectedAction,
        actualAction: 'Garment dropped or slipped downward off workbench standard path.',
        pointerBox: dropBox,
        handTelemetry,
        workActivity,
        workingConditions: {
          lighting: visibilityCondition,
          ergonomics: 'Sudden Downward Reach / Drop',
          safety: 'Garment Drop — NVA Waste',
        },
      },
    };
  }

  if (combinedScore < 0.24 && primary.score < 0.26) {
    return {
      nextEmpLuma: emp.luma,
      nextTrLuma: tr.luma,
      nextHandCoords,
      finding: {
        stepNumber: activeStep.stepNumber,
        stepName: activeStep.stepName,
        trainerTime: trVid.currentTime,
        employeeTime: sampledSec,
        color: isBlurry ? 'YELLOW' : 'GREEN',
        confidence: Number((0.96 - combinedScore * 0.35).toFixed(2)),
        mistakeHeadline: isBlurry
          ? 'MINOR CHECK — Camera Focus Slightly Soft'
          : `VALID (${workActivity.workSegregation}) — ${workActivity.activityType}`,
        mismatchPoints: points,
        mismatchCategory: isBlurry ? 'Video Visibility' : `${workActivity.activityType} (Valid)`,
        identifiedMismatches: isBlurry
          ? [
            {
              category: 'Video Visibility',
              area: 'Camera Feed',
              detail: 'Camera focus is slightly soft; lighting otherwise clear.',
              severity: 'YELLOW',
            },
          ]
          : [],
        exactObservation: isBlurry
          ? 'Posture and handling match, though camera focus is slightly soft.'
          : `${workActivity.activityType} verified as VALID (${workActivity.workSegregation}) matching Trainer standard.`,
        expectedAction: activeStep.expectedAction,
        actualAction: `${workActivity.activityType} performed cleanly with aligned posture and two-hand control.`,
        pointerBox: null,
        handTelemetry,
        workActivity,
        workingConditions: {
          lighting: visibilityCondition,
          ergonomics: 'Balanced Posture & Hands',
          safety: 'Standard Verified',
        },
      },
    };
  }

  const issueCount = categories.filter((c) => c.score >= 0.24).length;
  const affectedSummary =
    issueCount >= 2 && secondary.score >= 0.26
      ? `${primary.label} & ${secondary.label}`
      : primary.label;

  if (identifiedMismatches.length === 0) {
    identifiedMismatches.push({
      category: primary.label,
      area: primary.area,
      detail: primary.issue.replace(`${primary.label}: `, ''),
      deltaPct: Math.round(primary.score * 100),
      severity: combinedScore < 0.38 ? 'YELLOW' : 'RED',
    });
  }

  if (combinedScore < 0.38) {
    return {
      nextEmpLuma: emp.luma,
      nextTrLuma: tr.luma,
      nextHandCoords,
      finding: {
        stepNumber: activeStep.stepNumber,
        stepName: activeStep.stepName,
        trainerTime: trVid.currentTime,
        employeeTime: sampledSec,
        color: 'YELLOW',
        confidence: Number((0.8 + (combinedScore - 0.24) * 0.6).toFixed(2)),
        mistakeHeadline: `${workActivity.workValidity === 'VALID' ? 'VALID SUPPORTING (NVAR)' : 'MINOR DEVIATION'} — ${workActivity.activityType}`,
        mismatchPoints: points,
        mismatchCategory: `${workActivity.activityType} (${affectedSummary})`,
        identifiedMismatches,
        exactObservation: `${workActivity.activityType}: ${primary.issue}`,
        expectedAction: activeStep.expectedAction,
        actualAction: primary.issue,
        pointerBox: primary.box,
        handTelemetry,
        workActivity,
        workingConditions: {
          lighting: visibilityCondition,
          ergonomics: bodyScore >= 0.24 ? 'Posture Drift' : 'Minor Reach Strain',
          safety: `${primary.label} Check`,
        },
      },
    };
  }

  return {
    nextEmpLuma: emp.luma,
    nextTrLuma: tr.luma,
    nextHandCoords,
    finding: {
      stepNumber: activeStep.stepNumber,
      stepName: activeStep.stepName,
      trainerTime: trVid.currentTime,
      employeeTime: sampledSec,
      color: 'RED',
      confidence: Number(Math.min(0.97, 0.85 + (combinedScore - 0.38) * 0.3).toFixed(2)),
      mistakeHeadline: `NOT NEEDED (NVA) — ${affectedSummary} Issue`,
      mismatchPoints: points,
      mismatchCategory: `${workActivity.activityType} (${affectedSummary})`,
      identifiedMismatches,
      exactObservation: primary.issue,
      expectedAction: activeStep.expectedAction,
      actualAction: `${primary.issue} ${secondary.score >= 0.28 ? secondary.issue : ''}`.trim(),
      pointerBox: primary.box,
      handTelemetry,
      workActivity,
      workingConditions: {
        lighting: visibilityCondition,
        ergonomics: bodyScore >= 0.28 ? 'Posture Correction Needed' : 'Technique Mismatch',
        safety: `${primary.label} Violation`,
      },
    },
  };
}

// ============================================================================
// 4. ADITYA BIRLA LIFESTYLE BRANDS LOGO & THREE-SQUARE INDICATOR
// ============================================================================

function AdityaBirlaLogo({ className = 'w-14 h-14', isWatermark = false }) {
  return (
    <img
      src={logoImg}
      alt={isWatermark ? '' : 'Aditya Birla Lifestyle Brands Logo'}
      aria-hidden={isWatermark || undefined}
      className={`${className} object-contain select-none ${isWatermark ? 'rounded-xl' : 'rounded-md'}`}
    />
  );
}

function ThreeSquareIndicator({ activeColor, isReference = false }) {
  const squares = [
    {
      color: 'GREEN',
      label: 'Green: Match',
      activeClass: 'bg-emerald-500 ring-2 ring-emerald-200 scale-110 shadow-[0_0_12px_rgba(16,185,129,0.85)]',
      idleClass: 'bg-emerald-950/80 border border-emerald-800/50 opacity-35',
    },
    {
      color: 'YELLOW',
      label: 'Yellow: Minor Deviation',
      activeClass: 'bg-amber-400 ring-2 ring-amber-100 scale-110 shadow-[0_0_12px_rgba(251,191,36,0.85)]',
      idleClass: 'bg-amber-950/80 border border-amber-800/50 opacity-35',
    },
    {
      color: 'RED',
      label: 'Red: Confirmed Mistake',
      activeClass: 'bg-rose-600 ring-2 ring-rose-200 scale-110 shadow-[0_0_12px_rgba(225,29,72,0.9)]',
      idleClass: 'bg-rose-950/80 border border-rose-800/50 opacity-35',
    },
  ];

  return (
    <div className="flex items-center gap-1.5 bg-slate-950 px-2 py-1 rounded-lg border border-slate-800">
      {squares.map((sq) => {
        const isLit = isReference ? sq.color === 'GREEN' : activeColor === sq.color;
        return (
          <span
            key={sq.color}
            title={isReference ? 'Reference Standard Active' : sq.label}
            className={`w-4 h-4 rounded-sm transition-all duration-200 ${isLit ? sq.activeClass : sq.idleClass
              }`}
          />
        );
      })}
      {!isReference && activeColor === 'GREY' && (
        <span
          title="Grey: Insufficient Evidence / Glare"
          className="w-4 h-4 rounded-sm bg-slate-400 ring-2 ring-white scale-110 transition-all"
        />
      )}
    </div>
  );
}

// ============================================================================
// 4B. CYCLE TIME SEGREGATION HELPERS (VA / NVAR / NVA)
// ============================================================================

function classifyCycleCategory(finding) {
  if (!finding) return 'NVA';
  const seg = finding?.workActivity?.workSegregation;
  if (seg === 'VA' || seg === 'NVAR' || seg === 'NVA') return seg;
  if (finding.color === 'GREEN') return 'VA';
  if (finding.color === 'YELLOW') return 'NVAR';
  return 'NVA';
}

function formatCycleSeconds(sec) {
  if (!sec || sec < 0.05) return '0s';
  const rounded = Number(sec.toFixed(1));
  return Number.isInteger(rounded) ? `${Math.round(rounded)}s` : `${rounded.toFixed(1)}s`;
}

function computeRoundedPercentages(values) {
  const total = values.reduce((acc, v) => acc + v, 0);
  if (total <= 0) return values.map(() => 0);

  const exact = values.map((v) => (v / total) * 100);
  const floors = exact.map((p) => Math.floor(p));
  let remainder = 100 - floors.reduce((acc, f) => acc + f, 0);

  const ranked = exact
    .map((p, idx) => ({ idx, frac: p - floors[idx], val: values[idx] }))
    .filter((item) => item.val > 0)
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < ranked.length && remainder > 0; i++) {
    floors[ranked[i].idx] += 1;
    remainder -= 1;
  }

  return floors;
}

// ============================================================================
// 5. MAIN INTERACTIVE APPLICATION COMPONENT
// ============================================================================

export default function App() {
  const trainerVideoRef = useRef(null);
  const employeeVideoRef = useRef(null);
  const trainerUrlRef = useRef('');
  const employeeUrlRef = useRef('');
  const cvTrainerCanvasRef = useRef(null);
  const cvEmployeeCanvasRef = useRef(null);
  const prevEmpLumaRef = useRef(null);
  const prevTrLumaRef = useRef(null);
  const prevHandCoordsRef = useRef(null);
  const lastGeminiCallRef = useRef(0);
  const lastCycleSampleTimeRef = useRef(null);
  const inFlightRef = useRef(false);

  const [activeView, setActiveView] = useState('monitor');
  const [trainerVideoUrl, setTrainerVideoUrl] = useState('');
  const [employeeVideoUrl, setEmployeeVideoUrl] = useState('');
  const [trainerFileName, setTrainerFileName] = useState('');
  const [employeeFileName, setEmployeeFileName] = useState('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Playback State
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [empTime, setEmpTime] = useState(0);
  const [empDuration, setEmpDuration] = useState(24);
  const [trainerTime, setTrainerTime] = useState(0);

  // Live Findings, Timeline & Final Report State
  const [currentFinding, setCurrentFinding] = useState({
    stepNumber: 1,
    stepName: 'Awaiting Dual Videos',
    trainerTime: 0,
    employeeTime: 0,
    color: 'GREY',
    confidence: 0,
    mistakeHeadline: 'Upload Trainer & Employee Videos',
    exactObservation: 'Upload two videos and press Play to compare for DATA MISMATCH or OK.',
    mismatchPoints: [],
    expectedAction: 'Upload Expert Trainer reference video.',
    actualAction: 'Upload Employee performance video.',
    pointerBox: null,
    workingConditions: {
      lighting: 'Ready',
      ergonomics: 'Ready',
      safety: 'Ready',
    },
  });
  const [timelineSegments, setTimelineSegments] = useState([]);
  const [mistakeHistory, setMistakeHistory] = useState([]);
  const [cycleSamples, setCycleSamples] = useState([]);
  const [latencyMs, setLatencyMs] = useState(0);
  const [showFinalReport, setShowFinalReport] = useState(false);
  const [geminiApiKey, setGeminiApiKey] = useState(() => {
    try {
      return window.localStorage.getItem('ablbl_gemini_key') || '';
    } catch {
      return '';
    }
  });
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (trainerUrlRef.current) URL.revokeObjectURL(trainerUrlRef.current);
      if (employeeUrlRef.current) URL.revokeObjectURL(employeeUrlRef.current);
    };
  }, []);

  // Record segment, cycle time classification & unique mistakes into history as playback progresses
  const recordEvaluation = useCallback(
    (finding, durationSec, shouldRecordCycle = false, stepDeltaSec = 0) => {
      setCurrentFinding(finding);
      const safeDur = Math.max(durationSec || 24, 0.5);
      const t = Math.max(0, Math.min(safeDur, finding.employeeTime));

      if (shouldRecordCycle && stepDeltaSec > 0) {
        const category = classifyCycleCategory(finding);
        const workAct = finding.workActivity || {
          activityType: category === 'VA' ? 'Stitching' : category === 'NVAR' ? 'Picking Fabric' : 'Mishandling / Deviation',
          workValidity: category === 'NVA' ? 'NOT_NEEDED' : 'VALID',
          workSegregation: category,
        };
        setCycleSamples((prev) => [
          ...prev,
          {
            id: `cyc-${Date.now()}-${prev.length}`,
            timeSec: t,
            durationSec: stepDeltaSec,
            stepNumber: finding.stepNumber || 1,
            stepName: finding.stepName || 'Process Step',
            category,
            activityType: workAct.activityType,
            workValidity: workAct.workValidity,
            color: finding.color,
            headline: finding.mistakeHeadline,
          },
        ]);
      }

    // Update interactive color timeline without wiping prior segments when seeking
    setTimelineSegments((prev) => {
      const segStart = Math.max(0, t - 0.35);
      const segEnd = Math.min(safeDur, Math.max(t + 0.1, segStart + 0.25));

      const last = prev[prev.length - 1];
      if (
        last &&
        t >= last.startTime &&
        t <= last.endTime + 1.1 &&
        last.color === finding.color &&
        last.finding.stepNumber === finding.stepNumber
      ) {
        return [
          ...prev.slice(0, -1),
          {
            ...last,
            endTime: Math.min(safeDur, Math.max(last.endTime, segEnd)),
            finding,
          },
        ];
      }

      // If seeking inside or overlapping an earlier segment, merge cleanly instead of wiping history
      const existingIdx = prev.findIndex((s) => t >= s.startTime - 0.15 && t <= s.endTime + 0.15);
      if (existingIdx !== -1) {
        const existing = prev[existingIdx];
        if (existing.color === finding.color && existing.finding.stepNumber === finding.stepNumber) {
          const updated = [...prev];
          updated[existingIdx] = {
            ...existing,
            endTime: Math.min(safeDur, Math.max(existing.endTime, segEnd)),
            finding,
          };
          return updated;
        }
        return prev;
      }

      const nextStart = last && t > last.endTime && t - last.endTime <= 1.2 ? last.endTime : segStart;
      const nextSeg = {
        id: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        startTime: nextStart,
        endTime: Math.max(segEnd, nextStart + 0.25),
        color: finding.color,
        finding,
      };
      return [...prev, nextSeg].sort((a, b) => a.startTime - b.startTime);
    });

    // Log confirmed RED or YELLOW mistakes to the Mistake Summary list
    if (finding.color === 'RED' || finding.color === 'YELLOW') {
      setMistakeHistory((prev) => {
        const duplicate = prev.some(
          (m) =>
            m.mistakeHeadline === finding.mistakeHeadline &&
            Math.abs(m.employeeTime - finding.employeeTime) < 3.5
        );
        if (duplicate) return prev;
        return [...prev, { ...finding, id: `err-${Date.now()}-${Math.random()}` }];
      });
    }
  }, []);

  // Real-time Frame Analysis for Uploaded Videos (Local Multi-Zone CV + optional Gemini Vision)
  const analyzeUploadedFrames = useCallback(
    async (allowPaused = false) => {
      const empVid = employeeVideoRef.current;
      const trVid = trainerVideoRef.current;
      if (!empVid || !trVid || inFlightRef.current) return;
      if (!allowPaused && empVid.paused) return;
      if (empVid.readyState < 2 || trVid.readyState < 2) return;

      inFlightRef.current = true;
      const t0 = performance.now();

      try {
        if (!cvTrainerCanvasRef.current) {
          const c = document.createElement('canvas');
          c.width = CV_W;
          c.height = CV_H;
          cvTrainerCanvasRef.current = c;
        }
        if (!cvEmployeeCanvasRef.current) {
          const c = document.createElement('canvas');
          c.width = CV_W;
          c.height = CV_H;
          cvEmployeeCanvasRef.current = c;
        }

        const sampledSec = empVid.currentTime;
        const durationSec = empVid.duration || empDuration || 24;
        const shouldRecordCycle = !allowPaused;
        let stepDeltaSec = 0;
        if (shouldRecordCycle) {
          const prevSample = lastCycleSampleTimeRef.current;
          if (prevSample === null || sampledSec <= prevSample) {
            stepDeltaSec = Math.min(0.45 * playbackRate, Math.max(0.15, durationSec - sampledSec || 0.45));
          } else {
            stepDeltaSec = Math.min(1.0, Math.max(0.15, sampledSec - prevSample));
          }
          lastCycleSampleTimeRef.current = sampledSec;
        }
        const { finding: localFinding, nextEmpLuma, nextTrLuma, nextHandCoords } = evaluateUploadedVideoFrames(
          cvTrainerCanvasRef.current,
          cvEmployeeCanvasRef.current,
          trVid,
          empVid,
          sampledSec,
          durationSec,
          prevEmpLumaRef.current,
          prevTrLumaRef.current,
          prevHandCoordsRef.current
        );
        prevEmpLumaRef.current = nextEmpLuma;
        prevTrLumaRef.current = nextTrLuma;
        prevHandCoordsRef.current = nextHandCoords;

        const trimmedKey = geminiApiKey.trim();
        const now = performance.now();
        if (trimmedKey && now - lastGeminiCallRef.current > 1800) {
          lastGeminiCallRef.current = now;
          try {
            const grabBase64 = (video) => {
              const c = document.createElement('canvas');
              c.width = 480;
              c.height = 270;
              const ctx = c.getContext('2d');
              ctx.drawImage(video, 0, 0, c.width, c.height);
              return c.toDataURL('image/jpeg', 0.75).split(',')[1];
            };

            const trBase64 = grabBase64(trVid);
            const empBase64 = grabBase64(empVid);
            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
              trimmedKey
            )}`;

            const prompt = `Compare Image 1 (Expert Trainer Reference) and Image 2 (Employee Performance at ${sampledSec.toFixed(
              1
            )}s).
First verify:
1) Are both videos from the same workstation/task? If Image 2 is a completely different scene or unrelated video, set color="RED" and clearly state "There is a video mismatch: uploaded video does not match the Trainer workstation."
2) Is video visibility in good working condition (lighting, focus, glare, obstruction)? State this politely and clearly.
3) Inspect exact details of:
   - Work Activity Segregation:
     * "Stitching" -> VALID work (VA)
     * "Picking Fabric" -> VALID supporting work (NVAR)
     * "Garment Alignment & Folding" -> VALID work (VA/NVAR)
     * "Dropping Garment" -> NOT_NEEDED waste (NVA, color="RED")
     * "Mishandling / Deviation" -> NOT_NEEDED waste (NVA)
   - Fabric Handling (garment alignment, folding, smoothing, creases, dropping)
   - Hand Movement (two-hand vs single-hand grip, coordination, speed, tool use)
   - Body Language (posture, shoulder tilt, lean, ergonomic stance)
Respond in strict JSON:
{
  "stepNumber": 1 | 2 | 3,
  "stepName": "Step Name",
  "activityType": "Stitching" | "Picking Fabric" | "Garment Alignment & Folding" | "Dropping Garment" | "Mishandling / Deviation",
  "workValidity": "VALID" | "NOT_NEEDED",
  "workSegregation": "VA" | "NVAR" | "NVA",
  "color": "GREEN" | "YELLOW" | "RED" | "GREY",
  "confidence": 0.92,
  "mistakeHeadline": "Short clear headline (mention Fabric Handling / Hand Movement / Body Language / Video Mismatch)",
  "mismatchPoints": [
    "Fabric Handling: ...",
    "Hand Movement: ...",
    "Body Language: ...",
    "Video Visibility: ..."
  ],
  "exactObservation": "Clear single-sentence summary",
  "expectedAction": "What the Trainer standard demonstrates",
  "actualAction": "What the Employee is actually doing",
  "boxX": 25,
  "boxY": 25,
  "boxW": 35,
  "boxH": 40,
  "boxLabel": "Short callout label",
  "lighting": "Visibility & lighting condition",
  "ergonomics": "Body language / posture status",
  "safety": "Fabric & safety status"
}`;

            const response = await fetch(apiUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [
                  {
                    parts: [
                      { text: prompt },
                      { inlineData: { mimeType: 'image/jpeg', data: trBase64 } },
                      { inlineData: { mimeType: 'image/jpeg', data: empBase64 } },
                    ],
                  },
                ],
                generationConfig: { responseMimeType: 'application/json' },
              }),
            });

            if (response.ok) {
              const data = await response.json();
              const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
              if (rawText) {
                const parsed = JSON.parse(rawText);
                const color = ['GREEN', 'YELLOW', 'RED', 'GREY'].includes(parsed.color)
                  ? parsed.color
                  : 'YELLOW';
                const isIssue = color !== 'GREEN';
                const points =
                  Array.isArray(parsed.mismatchPoints) && parsed.mismatchPoints.length > 0
                    ? parsed.mismatchPoints
                    : [parsed.exactObservation || localFinding.exactObservation];

                const aiActivityType = parsed.activityType || localFinding.workActivity?.activityType || 'Stitching';
                const aiValidity =
                  parsed.workValidity === 'NOT_NEEDED' || /drop|mishandl|waste|mismatch/i.test(aiActivityType)
                    ? 'NOT_NEEDED'
                    : parsed.workValidity === 'VALID'
                      ? 'VALID'
                      : localFinding.workActivity?.workValidity || (color === 'RED' ? 'NOT_NEEDED' : 'VALID');
                const aiSeg = ['VA', 'NVAR', 'NVA'].includes(parsed.workSegregation)
                  ? parsed.workSegregation
                  : aiValidity === 'NOT_NEEDED'
                    ? 'NVA'
                    : /picking/i.test(aiActivityType)
                      ? 'NVAR'
                      : color === 'GREEN'
                        ? 'VA'
                        : 'NVAR';

                const aiFinding = {
                  stepNumber: parsed.stepNumber || localFinding.stepNumber,
                  stepName: parsed.stepName || localFinding.stepName,
                  trainerTime: trVid.currentTime,
                  employeeTime: sampledSec,
                  color,
                  confidence: parsed.confidence || 0.9,
                  mistakeHeadline: parsed.mistakeHeadline || localFinding.mistakeHeadline,
                  mismatchPoints: points,
                  exactObservation: parsed.exactObservation || points[0],
                  expectedAction: parsed.expectedAction || localFinding.expectedAction,
                  actualAction: parsed.actualAction || localFinding.actualAction,
                  pointerBox: isIssue
                    ? {
                      x: Math.max(2, Math.min(85, parsed.boxX ?? 28)),
                      y: Math.max(4, Math.min(80, parsed.boxY ?? 26)),
                      w: Math.max(12, Math.min(80, parsed.boxW ?? 34)),
                      h: Math.max(12, Math.min(75, parsed.boxH ?? 40)),
                      label: parsed.boxLabel || 'DATA MISMATCH',
                    }
                    : null,
                  handTelemetry: localFinding.handTelemetry,
                  workActivity: {
                    activityType: aiActivityType,
                    workValidity: aiValidity,
                    workSegregation: aiSeg,
                    ruleText:
                      aiValidity === 'NOT_NEEDED'
                        ? `Not Needed Work (${aiSeg} Waste) — ${aiActivityType}`
                        : `Valid ${aiSeg === 'NVAR' ? 'Supporting ' : ''}Work (${aiSeg}) — ${aiActivityType}`,
                  },
                  workingConditions: {
                    lighting: parsed.lighting || localFinding.workingConditions.lighting,
                    ergonomics: parsed.ergonomics || localFinding.workingConditions.ergonomics,
                    safety: parsed.safety || localFinding.workingConditions.safety,
                  },
                };
                setLatencyMs(Math.max(1, Math.round(performance.now() - t0)));
                recordEvaluation(aiFinding, durationSec, shouldRecordCycle, stepDeltaSec);
                return;
              }
            }
          } catch {
            // Fall back to local multi-zone CV finding
          }
        }

        setLatencyMs(Math.max(1, Math.round(performance.now() - t0)));
        recordEvaluation(localFinding, durationSec, shouldRecordCycle, stepDeltaSec);
      } catch {
        // Ignore transient decode errors during seek/load
      } finally {
        inFlightRef.current = false;
      }
    },
    [empDuration, geminiApiKey, playbackRate, recordEvaluation]
  );

  // Polling loop when custom uploaded videos are playing
  useEffect(() => {
    if (!isPlaying) return;
    analyzeUploadedFrames(false);
    const id = window.setInterval(() => analyzeUploadedFrames(false), 450);
    return () => window.clearInterval(id);
  }, [isPlaying, analyzeUploadedFrames]);

  const handleTrainerUpload = (file) => {
    if (!file) return;
    if (trainerUrlRef.current) URL.revokeObjectURL(trainerUrlRef.current);
    const url = URL.createObjectURL(file);
    trainerUrlRef.current = url;
    prevEmpLumaRef.current = null;
    prevTrLumaRef.current = null;
    prevHandCoordsRef.current = null;
    lastCycleSampleTimeRef.current = null;
    setTrainerVideoUrl(url);
    setTrainerFileName(file.name);
    setIsPlaying(false);
    setTrainerTime(0);
    setTimelineSegments([]);
    setMistakeHistory([]);
    setCycleSamples([]);
    setShowFinalReport(false);
    if (employeeVideoRef.current) {
      employeeVideoRef.current.pause();
      employeeVideoRef.current.currentTime = 0;
      setEmpTime(0);
    }
    setCurrentFinding((prev) => ({
      ...prev,
      color: employeeVideoUrl ? 'GREEN' : 'GREY',
      mistakeHeadline: employeeVideoUrl
        ? 'Both Videos Ready — Press Play'
        : 'Trainer Video Loaded — Upload Employee Video',
      exactObservation: employeeVideoUrl
        ? 'Press Play & Detect Mistakes to begin side-by-side monitoring.'
        : 'Now upload the Employee performance video to start comparison.',
      mismatchPoints: [],
      expectedAction: PROCESS_STEPS[0].expectedAction,
      actualAction: employeeVideoUrl ? 'Ready for playback.' : 'Waiting for employee video.',
      pointerBox: null,
    }));
  };

  const handleEmployeeUpload = (file) => {
    if (!file) return;
    if (employeeUrlRef.current) URL.revokeObjectURL(employeeUrlRef.current);
    const url = URL.createObjectURL(file);
    employeeUrlRef.current = url;
    prevEmpLumaRef.current = null;
    prevTrLumaRef.current = null;
    prevHandCoordsRef.current = null;
    lastCycleSampleTimeRef.current = null;
    setEmployeeVideoUrl(url);
    setEmployeeFileName(file.name);
    setIsPlaying(false);
    setEmpTime(0);
    setTimelineSegments([]);
    setMistakeHistory([]);
    setCycleSamples([]);
    setShowFinalReport(false);
    if (trainerVideoRef.current) {
      trainerVideoRef.current.pause();
      trainerVideoRef.current.currentTime = 0;
      setTrainerTime(0);
    }
    setCurrentFinding((prev) => ({
      ...prev,
      color: trainerVideoUrl ? 'GREEN' : 'GREY',
      mistakeHeadline: trainerVideoUrl
        ? 'Both Videos Ready — Press Play'
        : 'Employee Video Loaded — Upload Trainer Video',
      exactObservation: trainerVideoUrl
        ? 'Press Play & Detect Mistakes to begin side-by-side monitoring.'
        : 'Now upload the Expert Trainer reference video to start comparison.',
      mismatchPoints: [],
      expectedAction: trainerVideoUrl ? PROCESS_STEPS[0].expectedAction : 'Waiting for trainer video.',
      actualAction: 'Ready for playback.',
      pointerBox: null,
    }));
  };

  // Controls
  const togglePlayPause = async () => {
    const trVid = trainerVideoRef.current;
    const empVid = employeeVideoRef.current;

    if (!trainerVideoUrl || !employeeVideoUrl || !trVid || !empVid) {
      setIsPlaying(false);
      setCurrentFinding((prev) => ({
        ...prev,
        color: 'GREY',
        mistakeHeadline: !trainerVideoUrl && !employeeVideoUrl
          ? 'Upload Trainer & Employee Videos First'
          : !trainerVideoUrl
            ? 'Upload Expert Trainer Video to Compare'
            : 'Upload Employee Video to Compare',
        exactObservation: 'Both Trainer and Employee videos are required to run live comparison.',
        mismatchPoints: [
          trainerVideoUrl ? 'OK: Trainer reference video loaded' : 'Missing: Expert Trainer video',
          employeeVideoUrl ? 'OK: Employee performance video loaded' : 'Missing: Employee video',
        ],
        pointerBox: null,
      }));
      return;
    }

    const next = !isPlaying;
    if (next) {
      trVid.playbackRate = playbackRate;
      empVid.playbackRate = playbackRate;
      if (empVid.ended) {
        empVid.currentTime = 0;
        trVid.currentTime = 0;
        lastCycleSampleTimeRef.current = null;
      }
      try {
        await Promise.all([trVid.play(), empVid.play()]);
        setIsPlaying(true);
        analyzeUploadedFrames(true);
      } catch {
        trVid.pause();
        empVid.pause();
        setIsPlaying(false);
      }
    } else {
      trVid.pause();
      empVid.pause();
      lastCycleSampleTimeRef.current = null;
      setIsPlaying(false);
    }
  };

  const changeSpeed = (rate) => {
    setPlaybackRate(rate);
    if (trainerVideoRef.current) trainerVideoRef.current.playbackRate = rate;
    if (employeeVideoRef.current) employeeVideoRef.current.playbackRate = rate;
  };

  const jumpToTime = (targetSec) => {
    const dur = empDuration || 24;
    const clamped = Math.max(0, Math.min(dur, targetSec));
    setEmpTime(clamped);
    lastCycleSampleTimeRef.current = null;

    if (employeeVideoRef.current) {
      employeeVideoRef.current.currentTime = clamped;
      if (trainerVideoRef.current) {
        const trDur = trainerVideoRef.current.duration;
        const trTarget = trDur && Number.isFinite(trDur) ? clamped % trDur : clamped;
        trainerVideoRef.current.currentTime = trTarget;
        setTrainerTime(trTarget);
      }
      window.setTimeout(() => {
        prevEmpLumaRef.current = null;
        prevTrLumaRef.current = null;
        prevHandCoordsRef.current = null;
        analyzeUploadedFrames(true);
      }, 120);
    }
  };

  const resetSession = () => {
    setTimelineSegments([]);
    setMistakeHistory([]);
    setCycleSamples([]);
    setShowFinalReport(false);

    if (employeeVideoRef.current) {
      employeeVideoRef.current.pause();
      employeeVideoRef.current.currentTime = 0;
    }
    if (trainerVideoRef.current) {
      trainerVideoRef.current.pause();
      trainerVideoRef.current.currentTime = 0;
    }
    prevEmpLumaRef.current = null;
    prevTrLumaRef.current = null;
    prevHandCoordsRef.current = null;
    lastCycleSampleTimeRef.current = null;
    setEmpTime(0);
    setTrainerTime(0);
    setIsPlaying(false);
    window.setTimeout(() => analyzeUploadedFrames(true), 120);
  };

  const cycleMetrics = useMemo(() => {
    let vaSec = 0;
    let nvarSec = 0;
    let nvaSec = 0;
    const stepMap = new Map();
    const activityMap = new Map();

    for (const sample of cycleSamples) {
      if (sample.category === 'VA') vaSec += sample.durationSec;
      else if (sample.category === 'NVAR') nvarSec += sample.durationSec;
      else nvaSec += sample.durationSec;

      const actName =
        sample.activityType ||
        (sample.category === 'VA'
          ? 'Stitching'
          : sample.category === 'NVAR'
            ? 'Picking Fabric'
            : 'Dropping Garment');
      const actValidity = sample.workValidity || (sample.category === 'NVA' ? 'NOT_NEEDED' : 'VALID');
      const actKey = `${actName}::${actValidity}::${sample.category}`;
      const existingAct = activityMap.get(actKey) || {
        activityType: actName,
        workValidity: actValidity,
        segregation: sample.category,
        durationSec: 0,
        frames: 0,
        firstTimeSec: sample.timeSec,
      };
      existingAct.durationSec += sample.durationSec;
      existingAct.frames += 1;
      existingAct.firstTimeSec = Math.min(existingAct.firstTimeSec, sample.timeSec);
      activityMap.set(actKey, existingAct);

      const existing = stepMap.get(sample.stepNumber) || {
        stepNumber: sample.stepNumber,
        stepName: sample.stepName,
        vaSec: 0,
        nvarSec: 0,
        nvaSec: 0,
        totalSec: 0,
        frames: 0,
        firstTimeSec: sample.timeSec,
      };
      if (sample.category === 'VA') existing.vaSec += sample.durationSec;
      else if (sample.category === 'NVAR') existing.nvarSec += sample.durationSec;
      else existing.nvaSec += sample.durationSec;
      existing.totalSec += sample.durationSec;
      existing.frames += 1;
      existing.firstTimeSec = Math.min(existing.firstTimeSec, sample.timeSec);
      stepMap.set(sample.stepNumber, existing);
    }

    const totalSec = vaSec + nvarSec + nvaSec;
    const totalFrames = cycleSamples.length;
    const [vaPct, nvarPct, nvaPct] = computeRoundedPercentages([vaSec, nvarSec, nvaSec]);
    const trainerMatchScore =
      totalFrames === 0 || totalSec <= 0
        ? 100
        : Math.round(((vaSec + nvarSec * 0.5) / totalSec) * 100);

    const activityBreakdown = Array.from(activityMap.values())
      .sort((a, b) => b.durationSec - a.durationSec)
      .map((act) => ({
        ...act,
        pct: totalSec > 0 ? Math.round((act.durationSec / totalSec) * 100) : 0,
      }));

    const stitchingValidSec = activityBreakdown
      .filter((a) => a.workValidity === 'VALID' && a.segregation === 'VA')
      .reduce((acc, a) => acc + a.durationSec, 0);
    const pickingValidSec = activityBreakdown
      .filter((a) => a.workValidity === 'VALID' && a.segregation === 'NVAR')
      .reduce((acc, a) => acc + a.durationSec, 0);
    const notNeededWasteSec = activityBreakdown
      .filter((a) => a.workValidity === 'NOT_NEEDED')
      .reduce((acc, a) => acc + a.durationSec, 0);

    const indexedSteps = Array.from(stepMap.values())
      .sort((a, b) => a.stepNumber - b.stepNumber)
      .map((st) => {
        const [sVaPct, sNvarPct, sNvaPct] = computeRoundedPercentages([
          st.vaSec,
          st.nvarSec,
          st.nvaSec,
        ]);
        const sop = PROCESS_STEPS.find((p) => p.stepNumber === st.stepNumber);
        let dominant = 'VA';
        if (st.nvaSec >= st.vaSec && st.nvaSec >= st.nvarSec && st.nvaSec > 0) dominant = 'NVA';
        else if (st.nvarSec >= st.vaSec && st.nvarSec > 0) dominant = 'NVAR';
        return {
          ...st,
          vaPct: sVaPct,
          nvarPct: sNvarPct,
          nvaPct: sNvaPct,
          dominant,
          expectedAction: sop?.expectedAction || '',
          toolsRequired: sop?.toolsRequired || '',
        };
      });

    return {
      vaSec,
      nvarSec,
      nvaSec,
      totalSec,
      totalFrames,
      vaPct,
      nvarPct,
      nvaPct,
      trainerMatchScore,
      indexedSteps,
      activityBreakdown,
      stitchingValidSec,
      pickingValidSec,
      notNeededWasteSec,
    };
  }, [cycleSamples]);

  const activeColor = currentFinding?.color || 'GREY';
  const theme = STATUS_THEMES[activeColor];

  const generatedTimestamp = useMemo(
    () =>
      new Date().toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
    // Recompute when report metrics update so the PDF header timestamp is fresh
    [cycleMetrics.totalFrames, mistakeHistory.length, activeView]
  );

  const handleExportPdf = useCallback(async () => {
    if (isExportingPdf) return;
    if (isPlaying) {
      if (trainerVideoRef.current) trainerVideoRef.current.pause();
      if (employeeVideoRef.current) employeeVideoRef.current.pause();
      lastCycleSampleTimeRef.current = null;
      setIsPlaying(false);
    }

    setIsExportingPdf(true);
    try {
      await downloadMonitoringPdfReport({
        logoSrc: logoImg,
        generatedAt: new Date().toLocaleString(undefined, {
          year: 'numeric',
          month: 'short',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }),
        trainerFileName,
        employeeFileName,
        trainerTime,
        empTime,
        empDuration,
        playbackRate,
        latencyMs,
        analysisMode: geminiApiKey.trim()
          ? 'Local Multi-Zone CV + Gemini 2.5 Flash Vision'
          : 'Local Multi-Zone CV (Offline)',
        currentFinding,
        cycleMetrics,
        timelineSegments,
        mistakeHistory,
      });
    } finally {
      setIsExportingPdf(false);
    }
  }, [
    isExportingPdf,
    isPlaying,
    trainerFileName,
    employeeFileName,
    trainerTime,
    empTime,
    empDuration,
    playbackRate,
    latencyMs,
    geminiApiKey,
    currentFinding,
    cycleMetrics,
    timelineSegments,
    mistakeHistory,
  ]);

  return (
    <>
    <div className="print:hidden relative min-h-screen bg-slate-950 text-slate-100 p-2.5 sm:p-4 lg:p-5 font-sans overflow-x-hidden">
      {/* Subtle Centered Brand Watermark Background across Main Screen */}
      <div className="fixed inset-0 pointer-events-none z-0 flex items-center justify-center overflow-hidden">
        <div className="absolute w-[320px] h-[320px] sm:w-[620px] sm:h-[620px] rounded-full bg-amber-600/10 blur-[100px] sm:blur-[140px]" />
        <AdityaBirlaLogo className="w-[240px] h-[240px] sm:w-[420px] sm:h-[420px] opacity-[0.07]" isWatermark={true} />
      </div>

      <div className="relative z-10 max-w-[1550px] mx-auto space-y-3 sm:space-y-4">
        {/* =====================================================================
            TOP HEADER & MODE SWITCHER
           ===================================================================== */}
        <header className="bg-slate-900/95 backdrop-blur-md border border-slate-800/90 rounded-xl p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4 shadow-xl">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="shrink-0 p-1 bg-white rounded-lg border border-red-700/60 shadow-[0_0_20px_rgba(220,38,38,0.25)]">
              <AdityaBirlaLogo className="w-10 h-10 sm:w-12 sm:h-12 lg:w-14 lg:h-14" />
            </div>
            <div className="min-w-0 space-y-0.5 sm:space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm sm:text-lg lg:text-xl font-black tracking-wide text-white truncate">
                  NVA-Monitoring system
                </h1>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-400 leading-snug line-clamp-2 sm:line-clamp-none">
                NVA Process Compliance, Ergonomics &amp; Mismatch Detection Suite
              </p>
            </div>
          </div>

          {/* Action Buttons & Dashboard View Switcher */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap lg:justify-end items-stretch sm:items-center gap-2 text-xs w-full lg:w-auto">
            {/* Primary View Tabs */}
            <div className="grid grid-cols-2 sm:inline-flex items-center bg-slate-950 p-1 rounded-lg border border-slate-800 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setActiveView('monitor')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-md font-bold transition ${
                  activeView === 'monitor'
                    ? 'bg-cyan-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                }`}
              >
                <Video className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Live Video Monitor</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView('dashboard')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-md font-bold transition ${
                  activeView === 'dashboard'
                    ? 'bg-cyan-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">VA / NVAR / NVA</span>
                {cycleMetrics.totalFrames > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${
                      activeView === 'dashboard'
                        ? 'bg-slate-950/20 text-slate-950'
                        : 'bg-cyan-500/20 text-cyan-300'
                    }`}
                  >
                    {cycleMetrics.totalFrames}
                  </span>
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <button
                onClick={resetSession}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg font-bold border bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-400 transition min-h-[38px]"
              >
                <Video className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Reset / New</span>
              </button>

              <button
                onClick={() => {
                  setKeyDraft(geminiApiKey);
                  setShowKeyModal(true);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg font-bold border transition min-h-[38px] ${
                  geminiApiKey.trim()
                    ? 'bg-cyan-600/20 text-cyan-300 border-cyan-500/60 hover:bg-cyan-600/30'
                    : 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
                title="Optional: Add Gemini API Key for deep AI semantic analysis of fabric, hands & body language"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
                <span className="truncate">{geminiApiKey.trim() ? 'AI Vision Ready' : 'AI Vision Key'}</span>
              </button>

              <button
                onClick={() => {
                  setActiveView('monitor');
                  setShowFinalReport((v) => !v);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg font-bold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 transition min-h-[38px]"
              >
                <FileText className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span className="truncate">Summary ({mistakeHistory.length})</span>
              </button>

              <button
                type="button"
                onClick={handleExportPdf}
                disabled={isExportingPdf}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg font-bold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 border border-emerald-400 transition shadow min-h-[38px]"
                title="Download aligned A4 PDF report"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{isExportingPdf ? 'Generating...' : 'Export PDF'}</span>
              </button>
            </div>
          </div>
        </header>

        {/* =====================================================================
            WORKING CONDITIONS BAR
           ===================================================================== */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 sm:p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="bg-slate-950 border border-slate-800/80 rounded-lg px-2.5 py-2 sm:py-1.5 flex items-center justify-between sm:block gap-2 min-w-0">
            <div className="text-[10px] text-slate-400 flex items-center gap-1 shrink-0">
              <Sun className="w-3 h-3 text-amber-400" /> VISIBILITY &amp; LIGHT
            </div>
            <div className="font-semibold text-slate-100 truncate sm:mt-0.5 text-right sm:text-left min-w-0">
              {currentFinding?.workingConditions?.lighting || 'Good Working Condition'}
            </div>
          </div>

          <div className="bg-slate-950 border border-slate-800/80 rounded-lg px-2.5 py-2 sm:py-1.5 flex items-center justify-between sm:block gap-2 min-w-0">
            <div className="text-[10px] text-slate-400 flex items-center gap-1 shrink-0">
              <Hand className="w-3 h-3 text-cyan-400" /> ERGONOMICS
            </div>
            <div className="font-semibold text-slate-100 truncate sm:mt-0.5 text-right sm:text-left min-w-0">
              {currentFinding?.workingConditions?.ergonomics || 'Balanced'}
            </div>
          </div>

          <div className="bg-slate-950 border border-slate-800/80 rounded-lg px-2.5 py-2 sm:py-1.5 flex items-center justify-between sm:block gap-2 min-w-0">
            <div className="text-[10px] text-slate-400 flex items-center gap-1 shrink-0">
              <ShieldCheck className="w-3 h-3 text-emerald-400" /> SAFETY / QC
            </div>
            <div className="font-semibold text-slate-100 truncate sm:mt-0.5 text-right sm:text-left min-w-0">
              {currentFinding?.workingConditions?.safety || 'Verified'}
            </div>
          </div>
        </div>

        {/* =====================================================================
            DASHBOARD VIEW 2: VA / NVAR / NVA CYCLE TIME SEGREGATION
           ===================================================================== */}
        {activeView === 'dashboard' && (
          <div className="space-y-4">
            {/* 4-Card KPI Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {/* Card 1: Value-Added Time (VA) */}
              <div className="bg-slate-900/95 border border-emerald-500/40 rounded-xl p-4 flex flex-col justify-between gap-3 shadow-lg">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-400">
                    Value-Added Time (VA)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono text-[11px] font-bold">
                    {formatCycleSeconds(cycleMetrics.vaSec)}
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl sm:text-4xl font-black text-white font-mono tabular-nums">
                    {cycleMetrics.vaPct}%
                  </span>
                  <span className="text-xs font-semibold text-emerald-400">
                    ({formatCycleSeconds(cycleMetrics.vaSec)})
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${cycleMetrics.vaPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Exact match with Trainer standard
                  </p>
                </div>
              </div>

              {/* Card 2: Necessary NVA (NVAR) */}
              <div className="bg-slate-900/95 border border-amber-400/40 rounded-xl p-4 flex flex-col justify-between gap-3 shadow-lg">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                    Necessary NVA (NVAR)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/40 text-amber-300 font-mono text-[11px] font-bold">
                    {formatCycleSeconds(cycleMetrics.nvarSec)}
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl sm:text-4xl font-black text-white font-mono tabular-nums">
                    {cycleMetrics.nvarPct}%
                  </span>
                  <span className="text-xs font-semibold text-amber-300">
                    ({formatCycleSeconds(cycleMetrics.nvarSec)})
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className="h-full bg-amber-400 transition-all duration-300"
                      style={{ width: `${cycleMetrics.nvarPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Handling, reach &amp; setup adjustments
                  </p>
                </div>
              </div>

              {/* Card 3: Non-Value-Added Waste (NVA) */}
              <div className="bg-slate-900/95 border border-rose-500/40 rounded-xl p-4 flex flex-col justify-between gap-3 shadow-lg">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-rose-400">
                    Non-Value-Added Waste (NVA)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-300 font-mono text-[11px] font-bold">
                    {formatCycleSeconds(cycleMetrics.nvaSec)}
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl sm:text-4xl font-black text-white font-mono tabular-nums">
                    {cycleMetrics.nvaPct}%
                  </span>
                  <span className="text-xs font-semibold text-rose-400">
                    ({formatCycleSeconds(cycleMetrics.nvaSec)})
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className="h-full bg-rose-600 transition-all duration-300"
                      style={{ width: `${cycleMetrics.nvaPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Mistakes, fabric creasing &amp; deviations from Trainer
                  </p>
                </div>
              </div>

              {/* Card 4: Trainer Match Score */}
              <div className="bg-slate-900/95 border border-cyan-500/40 rounded-xl p-4 flex flex-col justify-between gap-3 shadow-lg">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-cyan-300">
                    Trainer Match Score
                  </span>
                  <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 font-mono text-[11px] font-bold inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {isPlaying ? 'LIVE' : 'CYCLE'}
                  </span>
                </div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl sm:text-4xl font-black text-white font-mono tabular-nums">
                    {cycleMetrics.trainerMatchScore}%
                  </span>
                  <span className="text-xs font-semibold text-cyan-300">
                    {cycleMetrics.totalFrames === 0 ? 'Baseline' : 'Compliance'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                    <div
                      className="h-full bg-cyan-400 transition-all duration-300"
                      style={{ width: `${cycleMetrics.trainerMatchScore}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-300 font-mono leading-snug">
                    Total Analysed Cycle: {formatCycleSeconds(cycleMetrics.totalSec)} (
                    {cycleMetrics.totalFrames} frames)
                  </p>
                </div>
              </div>
            </div>

            {/* CYCLE TIME SEGREGATION (VA vs. NVAR vs. NVA WASTE) */}
            <section className="bg-slate-900/95 border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4 shadow-lg">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800 pb-3.5">
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold tracking-wide text-white uppercase flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-cyan-400 shrink-0" />
                    CYCLE TIME SEGREGATION (VA vs. NVAR vs. NVA WASTE)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Proportional breakdown of operator time during video inspection
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    disabled={isExportingPdf}
                    className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold transition shadow min-h-[38px]"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{isExportingPdf ? 'Generating...' : 'Export PDF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('monitor')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold transition shadow min-h-[38px]"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Back to Monitor</span>
                  </button>
                </div>
              </div>

              {cycleMetrics.totalFrames === 0 ? (
                <div className="bg-slate-950 border border-dashed border-slate-700 rounded-xl p-5 text-center space-y-2.5">
                  <p className="text-xs sm:text-sm font-semibold text-slate-200">
                    Start video playback in Live Video Monitor to populate VA / NVAR / NVA segregation
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveView('monitor')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-bold border border-slate-700 transition"
                  >
                    <Video className="w-3.5 h-3.5" />
                    Open Live Video Monitor
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                    <span>0%</span>
                    <span className="text-slate-200 font-semibold">
                      Analysed Distribution ({formatCycleSeconds(cycleMetrics.totalSec)})
                    </span>
                    <span>100%</span>
                  </div>
                  <div className="h-9 w-full bg-slate-950 rounded-xl border border-slate-800 overflow-hidden flex">
                    {cycleMetrics.vaPct > 0 && (
                      <div
                        style={{ width: `${cycleMetrics.vaPct}%` }}
                        className="h-full bg-emerald-500 flex items-center justify-center text-[11px] font-extrabold text-slate-950 transition-all duration-300 overflow-hidden px-1"
                        title={`VA: ${cycleMetrics.vaPct}% (${formatCycleSeconds(cycleMetrics.vaSec)})`}
                      >
                        {cycleMetrics.vaPct >= 10 ? `VA ${cycleMetrics.vaPct}%` : ''}
                      </div>
                    )}
                    {cycleMetrics.nvarPct > 0 && (
                      <div
                        style={{ width: `${cycleMetrics.nvarPct}%` }}
                        className="h-full bg-amber-400 flex items-center justify-center text-[11px] font-extrabold text-slate-950 transition-all duration-300 overflow-hidden px-1"
                        title={`NVAR: ${cycleMetrics.nvarPct}% (${formatCycleSeconds(cycleMetrics.nvarSec)})`}
                      >
                        {cycleMetrics.nvarPct >= 10 ? `NVAR ${cycleMetrics.nvarPct}%` : ''}
                      </div>
                    )}
                    {cycleMetrics.nvaPct > 0 && (
                      <div
                        style={{ width: `${cycleMetrics.nvaPct}%` }}
                        className="h-full bg-rose-600 flex items-center justify-center text-[11px] font-extrabold text-white transition-all duration-300 overflow-hidden px-1"
                        title={`NVA: ${cycleMetrics.nvaPct}% (${formatCycleSeconds(cycleMetrics.nvaSec)})`}
                      >
                        {cycleMetrics.nvaPct >= 10 ? `NVA ${cycleMetrics.nvaPct}%` : ''}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 3-Column Legend Definition Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="bg-slate-950 border border-emerald-500/30 rounded-xl p-3 flex items-start gap-3">
                  <span className="w-3 h-3 rounded-sm bg-emerald-500 shrink-0 mt-1" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-emerald-400">
                        VA — Value-Added Time
                      </span>
                      <span className="text-[11px] font-mono text-slate-300 shrink-0">
                        {cycleMetrics.vaPct}% • {formatCycleSeconds(cycleMetrics.vaSec)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Direct transformation matching Trainer standard
                    </p>
                  </div>
                </div>

                <div className="bg-slate-950 border border-amber-400/30 rounded-xl p-3 flex items-start gap-3">
                  <span className="w-3 h-3 rounded-sm bg-amber-400 shrink-0 mt-1" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-amber-300">
                        NVAR — Necessary Non-Value-Added
                      </span>
                      <span className="text-[11px] font-mono text-slate-300 shrink-0">
                        {cycleMetrics.nvarPct}% • {formatCycleSeconds(cycleMetrics.nvarSec)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Setup, inspection, reach &amp; minor adjustment
                    </p>
                  </div>
                </div>

                <div className="bg-slate-950 border border-rose-500/30 rounded-xl p-3 flex items-start gap-3">
                  <span className="w-3 h-3 rounded-sm bg-rose-600 shrink-0 mt-1" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-rose-400">
                        NVA — Non-Value-Added (Waste)
                      </span>
                      <span className="text-[11px] font-mono text-slate-300 shrink-0">
                        {cycleMetrics.nvaPct}% • {formatCycleSeconds(cycleMetrics.nvaSec)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Deviations, rework, mishandling &amp; idle delays
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* STEP-BY-STEP VA / NVAR / NVA BREAKDOWN */}
            <section className="bg-slate-900/95 border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <h2 className="text-sm sm:text-base font-extrabold tracking-wide text-white uppercase flex items-center gap-2">
                  <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
                  STEP-BY-STEP VA / NVAR / NVA BREAKDOWN
                </h2>
                <span className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-300">
                  {cycleMetrics.indexedSteps.length} / {PROCESS_STEPS.length} Steps Indexed
                </span>
              </div>

              {cycleMetrics.indexedSteps.length === 0 ? (
                <div className="bg-slate-950 border border-dashed border-slate-700 rounded-xl p-6 text-center text-xs sm:text-sm text-slate-400">
                  No indexed steps yet. Upload Trainer &amp; Employee videos and start playback.
                </div>
              ) : (
                <div className="space-y-3">
                  {cycleMetrics.indexedSteps.map((step) => (
                    <div
                      key={step.stepNumber}
                      className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3"
                    >
                      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs sm:text-sm font-extrabold text-white">
                              Step {step.stepNumber}: {step.stepName}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                                step.dominant === 'VA'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                  : step.dominant === 'NVAR'
                                  ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                                  : 'bg-rose-600/25 text-rose-300 border border-rose-500/40'
                              }`}
                            >
                              Primary: {step.dominant}
                            </span>
                          </div>
                          {step.expectedAction && (
                            <p className="text-[11px] text-slate-400 leading-snug">
                              {step.expectedAction}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
                          <span className="text-xs font-mono text-slate-300">
                            {formatCycleSeconds(step.totalSec)} ({step.frames} frames)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveView('monitor');
                              jumpToTime(step.firstTimeSec);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-bold border border-slate-700 transition"
                          >
                            Inspect <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Step Segregated Progress Bar */}
                      <div className="h-3 w-full bg-slate-900 rounded-full overflow-hidden flex border border-slate-800">
                        {step.vaPct > 0 && (
                          <div
                            style={{ width: `${step.vaPct}%` }}
                            className="h-full bg-emerald-500 transition-all duration-300"
                          />
                        )}
                        {step.nvarPct > 0 && (
                          <div
                            style={{ width: `${step.nvarPct}%` }}
                            className="h-full bg-amber-400 transition-all duration-300"
                          />
                        )}
                        {step.nvaPct > 0 && (
                          <div
                            style={{ width: `${step.nvaPct}%` }}
                            className="h-full bg-rose-600 transition-all duration-300"
                          />
                        )}
                      </div>

                      {/* Aligned VA / NVAR / NVA Step Metrics */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                        <div className="bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2">
                          <span className="font-bold text-emerald-400">VA</span>
                          <span className="font-mono text-slate-200">
                            {step.vaPct}% ({formatCycleSeconds(step.vaSec)})
                          </span>
                        </div>
                        <div className="bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2">
                          <span className="font-bold text-amber-300">NVAR</span>
                          <span className="font-mono text-slate-200">
                            {step.nvarPct}% ({formatCycleSeconds(step.nvarSec)})
                          </span>
                        </div>
                        <div className="bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2">
                          <span className="font-bold text-rose-400">NVA</span>
                          <span className="font-mono text-slate-200">
                            {step.nvaPct}% ({formatCycleSeconds(step.nvaSec)})
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* WORK PROCESS SEGREGATION BY ACTIVITY CONDITION */}
            <section className="bg-slate-900/95 border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold tracking-wide text-white uppercase flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    WORK PROCESS SEGREGATION BY CONDITION
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Valid Work (Stitching VA &amp; Picking Fabric NVAR) vs. Not Needed Work (Dropping Garment NVA Waste)
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-300">
                  {cycleMetrics.activityBreakdown.length} Activity Class{cycleMetrics.activityBreakdown.length === 1 ? '' : 'es'}
                </span>
              </div>

              {/* 3 Condition Rule Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="bg-slate-950 border border-emerald-500/40 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-emerald-400">Stitching / Transformation</span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-extrabold">
                      VALID • VA
                    </span>
                  </div>
                  <div className="text-lg font-black font-mono text-white">
                    {cycleMetrics.totalSec > 0
                      ? `${Math.round((cycleMetrics.stitchingValidSec / cycleMetrics.totalSec) * 100)}%`
                      : '0%'}{' '}
                    <span className="text-xs font-semibold text-emerald-400">
                      ({formatCycleSeconds(cycleMetrics.stitchingValidSec)})
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Valid direct value-added garment stitching &amp; alignment
                  </p>
                </div>

                <div className="bg-slate-950 border border-amber-400/40 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-amber-300">Picking the Fabric</span>
                    <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-400/40 text-[10px] font-extrabold">
                      VALID • NVAR
                    </span>
                  </div>
                  <div className="text-lg font-black font-mono text-white">
                    {cycleMetrics.totalSec > 0
                      ? `${Math.round((cycleMetrics.pickingValidSec / cycleMetrics.totalSec) * 100)}%`
                      : '0%'}{' '}
                    <span className="text-xs font-semibold text-amber-300">
                      ({formatCycleSeconds(cycleMetrics.pickingValidSec)})
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Valid supporting fabric pickup, reach &amp; tag check
                  </p>
                </div>

                <div className="bg-slate-950 border border-rose-500/40 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-rose-400">Dropping Garment / Waste</span>
                    <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold">
                      NOT NEEDED • NVA
                    </span>
                  </div>
                  <div className="text-lg font-black font-mono text-white">
                    {cycleMetrics.totalSec > 0
                      ? `${Math.round((cycleMetrics.notNeededWasteSec / cycleMetrics.totalSec) * 100)}%`
                      : '0%'}{' '}
                    <span className="text-xs font-semibold text-rose-400">
                      ({formatCycleSeconds(cycleMetrics.notNeededWasteSec)})
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    Not needed work: dropped garment, mishandling &amp; delays
                  </p>
                </div>
              </div>

              {cycleMetrics.activityBreakdown.length > 0 && (
                <div className="space-y-2">
                  {cycleMetrics.activityBreakdown.map((act) => {
                    const isNotNeeded = act.workValidity === 'NOT_NEEDED';
                    const isNvar = act.segregation === 'NVAR';
                    return (
                      <div
                        key={`${act.activityType}-${act.segregation}-${act.workValidity}`}
                        className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                              isNotNeeded
                                ? 'bg-rose-600 text-white'
                                : isNvar
                                  ? 'bg-amber-400 text-slate-950'
                                  : 'bg-emerald-500 text-slate-950'
                            }`}
                          >
                            {isNotNeeded ? 'NOT NEEDED' : 'VALID'} • {act.segregation}
                          </span>
                          <span className="font-bold text-white truncate">{act.activityType}</span>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 font-mono text-[11px]">
                          <span className="text-slate-400">{act.frames} frames</span>
                          <span className="font-bold text-slate-100">
                            {act.pct}% ({formatCycleSeconds(act.durationSec)})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveView('monitor');
                              jumpToTime(act.firstTimeSec);
                            }}
                            className="text-cyan-400 hover:underline font-sans font-bold"
                          >
                            Jump →
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* =====================================================================
            MAIN WORKSPACE: SIDE-BY-SIDE VIDEO PANELS + LIVE MISTAKE CALLOUT PANEL
            (Kept mounted so uploaded videos & playback refs remain intact)
           ===================================================================== */}
        <div className={activeView === 'monitor' ? 'space-y-3 sm:space-y-4' : 'hidden'}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
          {/* LEFT 7-8 COLS: TRAINER VS EMPLOYEE VIDEOS & INTERACTIVE TIMELINE */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-3 sm:space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              {/* ---------------------------------------------------------------
                  PANEL 1: EXPERT TRAINER (REFERENCE STANDARD)
                 --------------------------------------------------------------- */}
              <div className="bg-slate-900/90 backdrop-blur-sm border border-slate-800 rounded-xl overflow-hidden flex flex-col shadow-lg">
                <div className="px-3 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] sm:text-xs font-extrabold tracking-wider text-emerald-400 uppercase truncate">
                      TRAINER — Reference Standard
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Ref: {trainerTime.toFixed(1)}s
                    </div>
                  </div>

                  {/* Trainer Panel 3-Square Colored Indicator */}
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="cursor-pointer px-2.5 py-1.5 sm:py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1">
                      <Upload className="w-3 h-3 text-emerald-400" />
                      Upload
                      <input
                        type="file"
                        accept="video/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleTrainerUpload(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <ThreeSquareIndicator activeColor="GREEN" isReference={true} />
                  </div>
                </div>
                <div className="relative aspect-video bg-black/90 flex items-center justify-center overflow-hidden">
                  {trainerVideoUrl ? (
                    <video
                      ref={trainerVideoRef}
                      src={trainerVideoUrl}
                      muted
                      loop
                      playsInline
                      onLoadedData={() => analyzeUploadedFrames(true)}
                      onTimeUpdate={(e) => setTrainerTime(e.currentTarget.currentTime)}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="text-xs text-slate-500 text-center p-4">
                      Upload Expert Trainer Reference Video (.mp4 / .webm)
                    </div>
                  )}

                  {/* Trainer Reference Hand Capture Markers */}
                  {trainerVideoUrl && currentFinding?.handTelemetry && (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      <line
                        x1={currentFinding.handTelemetry.left.trainerXPct}
                        y1={currentFinding.handTelemetry.left.trainerYPct}
                        x2={currentFinding.handTelemetry.right.trainerXPct}
                        y2={currentFinding.handTelemetry.right.trainerYPct}
                        stroke="rgba(16, 185, 129, 0.45)"
                        strokeWidth="0.45"
                        strokeDasharray="1.5 1.2"
                      />
                      {[
                        {
                          tag: 'T-L',
                          x: currentFinding.handTelemetry.left.trainerXPct,
                          y: currentFinding.handTelemetry.left.trainerYPct,
                        },
                        {
                          tag: 'T-R',
                          x: currentFinding.handTelemetry.right.trainerXPct,
                          y: currentFinding.handTelemetry.right.trainerYPct,
                        },
                      ].map((h) => (
                        <g key={h.tag}>
                          <circle
                            cx={h.x}
                            cy={h.y}
                            r="2.4"
                            fill="rgba(16, 185, 129, 0.18)"
                            stroke="#10b981"
                            strokeWidth="0.55"
                          />
                          <circle cx={h.x} cy={h.y} r="0.65" fill="#6ee7b7" />
                        </g>
                      ))}
                    </svg>
                  )}

                  {/* Bottom Reference Overlay */}
                  <div className="absolute bottom-2 left-2 right-2 bg-slate-950/85 border border-emerald-500/40 rounded-lg px-2 py-1 sm:px-2.5 sm:py-1.5 flex items-center justify-between gap-2 text-[10px] sm:text-[11px]">
                    <span className="text-emerald-300 font-bold truncate">
                      Step {currentFinding?.stepNumber}: {currentFinding?.stepName}
                    </span>
                    <span className="text-emerald-400 font-mono shrink-0">BASELINE</span>
                  </div>
                </div>
              </div>

              {/* ---------------------------------------------------------------
                  PANEL 2: EMPLOYEE PERFORMANCE + ON-VIDEO MISTAKE POINTER BOX
                 --------------------------------------------------------------- */}
              <div
                className={`bg-slate-900/90 backdrop-blur-sm border-2 rounded-xl overflow-hidden flex flex-col shadow-lg transition-colors duration-200 ${theme.border}`}
              >
                <div className="px-3 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] sm:text-xs font-extrabold tracking-wider text-white uppercase truncate">
                      EMPLOYEE — Live Comparison
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Time: {empTime.toFixed(1)}s / {empDuration.toFixed(1)}s
                    </div>
                  </div>

                  {/* Employee Panel 3-Square Colored Indicator (Lights up Green/Yellow/Red live!) */}
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="cursor-pointer px-2.5 py-1.5 sm:py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 flex items-center gap-1">
                      <Upload className="w-3 h-3 text-cyan-400" />
                      Upload
                      <input
                        type="file"
                        accept="video/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleEmployeeUpload(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <ThreeSquareIndicator activeColor={activeColor} isReference={false} />
                  </div>
                </div>

                {/* Video Viewport with Direct Visual Mistake Reticle & Pointer */}
                <div className="relative aspect-video bg-black/90 flex items-center justify-center overflow-hidden">
                  {employeeVideoUrl ? (
                    <video
                      ref={employeeVideoRef}
                      src={employeeVideoUrl}
                      muted
                      playsInline
                      onLoadedMetadata={(e) => {
                        setEmpDuration(e.currentTarget.duration || 24);
                        e.currentTarget.playbackRate = playbackRate;
                      }}
                      onLoadedData={() => analyzeUploadedFrames(true)}
                      onTimeUpdate={(e) => setEmpTime(e.currentTarget.currentTime)}
                      onEnded={() => {
                        if (trainerVideoRef.current) trainerVideoRef.current.pause();
                        setIsPlaying(false);
                        analyzeUploadedFrames(true);
                        setShowFinalReport(true);
                      }}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="text-xs text-slate-500 text-center p-4">
                      Upload Employee Performance Video (.mp4 / .webm)
                    </div>
                  )}

                  {/* EXACT HAND-MOVEMENT CAPTURE RETICLES & DRIFT VECTORS (SVG OVERLAY) */}
                  {employeeVideoUrl && currentFinding?.handTelemetry && (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      {/* Bimanual Span Line connecting Employee Left & Right Hand */}
                      <line
                        x1={currentFinding.handTelemetry.left.xPct}
                        y1={currentFinding.handTelemetry.left.yPct}
                        x2={currentFinding.handTelemetry.right.xPct}
                        y2={currentFinding.handTelemetry.right.yPct}
                        stroke="rgba(34, 211, 238, 0.55)"
                        strokeWidth="0.45"
                        strokeDasharray="1.5 1.2"
                      />

                      {[
                        { key: 'L', data: currentFinding.handTelemetry.left },
                        { key: 'R', data: currentFinding.handTelemetry.right },
                      ].map(({ key, data }) => {
                        const isOff = data.status === 'Off-Path';
                        const isMinor = data.status === 'Minor Drift';
                        const strokeColor = isOff
                          ? '#f43f5e'
                          : isMinor
                            ? '#fbbf24'
                            : '#10b981';
                        const fillSoft = isOff
                          ? 'rgba(244, 63, 94, 0.22)'
                          : isMinor
                            ? 'rgba(251, 191, 36, 0.22)'
                            : 'rgba(16, 185, 129, 0.18)';
                        const showDriftLine = data.driftDist >= 7;

                        return (
                          <g key={key}>
                            {showDriftLine && (
                              <>
                                <circle
                                  cx={data.trainerXPct}
                                  cy={data.trainerYPct}
                                  r="1.8"
                                  fill="none"
                                  stroke="rgba(16, 185, 129, 0.7)"
                                  strokeWidth="0.45"
                                  strokeDasharray="1 0.8"
                                />
                                <line
                                  x1={data.trainerXPct}
                                  y1={data.trainerYPct}
                                  x2={data.xPct}
                                  y2={data.yPct}
                                  stroke={strokeColor}
                                  strokeWidth="0.6"
                                  strokeDasharray="1.4 0.9"
                                />
                              </>
                            )}
                            <circle
                              cx={data.xPct}
                              cy={data.yPct}
                              r="3.2"
                              fill={fillSoft}
                              stroke={strokeColor}
                              strokeWidth="0.65"
                            />
                            <line
                              x1={data.xPct - 4.5}
                              y1={data.yPct}
                              x2={data.xPct + 4.5}
                              y2={data.yPct}
                              stroke={strokeColor}
                              strokeWidth="0.4"
                            />
                            <line
                              x1={data.xPct}
                              y1={data.yPct - 4.5}
                              x2={data.xPct}
                              y2={data.yPct + 4.5}
                              stroke={strokeColor}
                              strokeWidth="0.4"
                            />
                            <circle cx={data.xPct} cy={data.yPct} r="0.8" fill="#ffffff" />
                          </g>
                        );
                      })}
                    </svg>
                  )}

                  {/* Compact Left/Right Hand Coordinate Badges on Employee Frame */}
                  {employeeVideoUrl && currentFinding?.handTelemetry && (
                    <>
                      {[
                        { tag: 'L', data: currentFinding.handTelemetry.left },
                        { tag: 'R', data: currentFinding.handTelemetry.right },
                      ].map(({ tag, data }) => {
                        const badgeColor =
                          data.status === 'Off-Path'
                            ? 'bg-rose-600/95 text-white border-rose-300'
                            : data.status === 'Minor Drift'
                              ? 'bg-amber-400/95 text-slate-950 border-amber-200'
                              : 'bg-emerald-500/90 text-slate-950 border-emerald-200';
                        return (
                          <div
                            key={tag}
                            style={{
                              left: `${Math.max(2, Math.min(68, data.xPct - 6))}%`,
                              top: `${Math.max(2, Math.min(72, data.yPct - 11))}%`,
                            }}
                            className={`absolute pointer-events-none px-1 sm:px-1.5 py-0.5 rounded border text-[8px] sm:text-[9px] font-mono font-extrabold shadow leading-none whitespace-nowrap ${badgeColor}`}
                          >
                            {tag} {data.xPct},{data.yPct} • {data.speedPct}%
                          </div>
                        );
                      })}
                    </>
                  )}

                  {/* PRECISION HOTSPOT CORNER-BRACKET CALLOUT (NO OPAQUE SQUARE) */}
                  {currentFinding?.pointerBox && (
                    <div
                      style={{
                        left: `${currentFinding.pointerBox.x}%`,
                        top: `${currentFinding.pointerBox.y}%`,
                        width: `${currentFinding.pointerBox.w}%`,
                        height: `${currentFinding.pointerBox.h}%`,
                      }}
                      className="absolute pointer-events-none transition-all duration-200"
                    >
                      {/* Lightweight L-Shaped Corner Brackets Only */}
                      <span
                        className={`absolute top-0 left-0 w-3.5 h-3.5 border-t-2 border-l-2 ${
                          activeColor === 'RED'
                            ? 'border-rose-400'
                            : activeColor === 'YELLOW'
                              ? 'border-amber-300'
                              : 'border-slate-300'
                        }`}
                      />
                      <span
                        className={`absolute top-0 right-0 w-3.5 h-3.5 border-t-2 border-r-2 ${
                          activeColor === 'RED'
                            ? 'border-rose-400'
                            : activeColor === 'YELLOW'
                              ? 'border-amber-300'
                              : 'border-slate-300'
                        }`}
                      />
                      <span
                        className={`absolute bottom-0 left-0 w-3.5 h-3.5 border-b-2 border-l-2 ${
                          activeColor === 'RED'
                            ? 'border-rose-400'
                            : activeColor === 'YELLOW'
                              ? 'border-amber-300'
                              : 'border-slate-300'
                        }`}
                      />
                      <span
                        className={`absolute bottom-0 right-0 w-3.5 h-3.5 border-b-2 border-r-2 ${
                          activeColor === 'RED'
                            ? 'border-rose-400'
                            : activeColor === 'YELLOW'
                              ? 'border-amber-300'
                              : 'border-slate-300'
                        }`}
                      />

                      {/* Floating Pointer Pill */}
                      <div
                        className={`absolute max-w-[85vw] sm:max-w-[160%] truncate px-1.5 sm:px-2 py-0.5 rounded text-[8px] sm:text-[10px] font-extrabold shadow-md flex items-center gap-1 ${currentFinding.pointerBox.y < 16 ? 'top-1' : '-top-6'
                          } ${currentFinding.pointerBox.x > 55 ? 'right-0' : 'left-0'} ${activeColor === 'RED'
                            ? 'bg-rose-600 text-white'
                            : activeColor === 'YELLOW'
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-700 text-white'
                          }`}
                      >
                        <Crosshair className="w-3 h-3 shrink-0" />
                        <span className="truncate">{currentFinding.pointerBox.label}</span>
                      </div>
                    </div>
                  )}

                  {/* Live Status Pill at Bottom of Employee Frame */}
                  <div
                    className={`absolute bottom-2 left-2 right-2 bg-slate-950/90 border rounded-lg px-2 py-1 sm:px-2.5 sm:py-1.5 flex items-center justify-between text-[10px] sm:text-[11px] ${theme.border}`}
                  >
                    <span className={`font-bold truncate pr-2 ${theme.text}`}>
                      {currentFinding?.mistakeHeadline}
                    </span>
                    <span className={`px-1.5 sm:px-2 py-0.5 rounded text-[9px] sm:text-[10px] shrink-0 ${theme.badge}`}>
                      {theme.short}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* PLAYBACK CONTROLS & CLICKABLE COLOR-CODED TIMELINE */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 sm:p-4 space-y-3 shadow-lg">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    onClick={togglePlayPause}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs transition shadow"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {isPlaying ? 'Pause Video' : 'Play & Detect Mistakes'}
                  </button>
                  <button
                    onClick={resetSession}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition"
                    title="Reset timeline & restart from 0.0s"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                </div>

                {/* Speed Selector */}
                <div className="flex items-center justify-between sm:justify-end gap-1.5 text-xs">
                  <div className="flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-slate-400" />
                    <span className="text-slate-400 mr-1">Speed:</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[0.5, 1, 1.5].map((r) => (
                      <button
                        key={r}
                        onClick={() => changeSpeed(r)}
                        className={`px-3 sm:px-2.5 py-1.5 sm:py-1 rounded font-mono transition ${playbackRate === r
                            ? 'bg-cyan-500 text-slate-950 font-bold'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                      >
                        {r}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Interactive Color-Coded Scrubber Bar (Mouse + Touch) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                  <span>0.0s</span>
                  <span className="text-cyan-300 font-semibold text-center truncate">
                    <span className="hidden sm:inline">Click or drag any segment to jump </span>
                    <span className="sm:hidden">Tap bar to seek </span>({empTime.toFixed(1)}s)
                  </span>
                  <span>{empDuration.toFixed(1)}s</span>
                </div>

                <div
                  className="relative h-11 sm:h-8 w-full bg-slate-950 rounded-lg overflow-hidden cursor-pointer border border-slate-700 touch-none select-none"
                  onPointerDown={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    jumpToTime(ratio * empDuration);
                  }}
                  onPointerMove={(e) => {
                    if (e.buttons !== 1 && e.pointerType === 'mouse') return;
                    if (e.pointerType !== 'mouse' || e.buttons === 1) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      jumpToTime(ratio * empDuration);
                    }
                  }}
                >
                  {timelineSegments.map((seg) => {
                    const leftPct = empDuration > 0 ? (seg.startTime / empDuration) * 100 : 0;
                    const widthPct =
                      empDuration > 0 ? ((seg.endTime - seg.startTime) / empDuration) * 100 : 0;
                    const segTheme = STATUS_THEMES[seg.color];
                    return (
                      <div
                        key={seg.id}
                        style={{
                          left: `${Math.max(0, Math.min(99, leftPct))}%`,
                          width: `${Math.max(widthPct, 1.4)}%`,
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          jumpToTime(seg.startTime);
                        }}
                        title={`${seg.finding.stepName} (${seg.startTime.toFixed(1)}s): ${seg.finding.mistakeHeadline
                          }`}
                        className={`absolute top-0 bottom-0 border-r border-slate-950/50 transition-colors ${segTheme.timelineBar}`}
                      />
                    );
                  })}

                  {/* Playhead Needle */}
                  {empDuration > 0 && (
                    <div
                      style={{ left: `${Math.min(100, (empTime / empDuration) * 100)}%` }}
                      className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_#fff] pointer-events-none"
                    />
                  )}
                </div>

                {/* Color Legend */}
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400 pt-1">
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-emerald-500" /> Green: Match
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-amber-400" /> Yellow: Minor Mistake /
                    Deviation
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-rose-600" /> Red: Confirmed Mistake
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-slate-500" /> Grey: Glare / Unclear
                    Evidence
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT 4-5 COLS: LIVE MISTAKE POINT-OUT & COACHING PANEL */}
          <aside
            className={`relative overflow-hidden lg:col-span-5 xl:col-span-4 bg-slate-900/90 backdrop-blur-sm border-2 rounded-xl p-3 sm:p-4 flex flex-col justify-between space-y-4 shadow-lg transition-colors duration-200 ${theme.border}`}
          >
            <AdityaBirlaLogo className="absolute right-4 bottom-12 w-44 h-44 opacity-[0.05] pointer-events-none" isWatermark={true} />
            <div className="relative z-10 space-y-3.5">
              {/* Status Banner & Point-by-Point Mismatch / OK List */}
              <div
                className={`p-3 rounded-lg border flex items-start gap-2.5 ${theme.bgSoft} ${theme.border}`}
              >
                {activeColor === 'GREEN' && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                )}
                {activeColor === 'YELLOW' && (
                  <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                )}
                {activeColor === 'RED' && (
                  <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                )}
                {activeColor === 'GREY' && (
                  <HelpCircle className="w-5 h-5 text-slate-300 shrink-0 mt-0.5" />
                )}
                <div className="w-full">
                  <div className={`text-xs font-extrabold ${theme.text}`}>
                    {currentFinding?.mistakeHeadline}
                  </div>
                  {currentFinding?.mismatchPoints && currentFinding.mismatchPoints.length > 0 ? (
                    <ul className="mt-2 space-y-1.5 text-[11px] text-slate-200">
                      {currentFinding.mismatchPoints.map((pt, idx) => {
                        const isMismatchPt =
                          /mismatch|skipped|offset|uneven|bunched|diverges|asymmetric|fast or jerky|poor|different scene|does not match|visibility issue|impair|not needed|dropping garment|nva waste/i.test(
                            pt
                          );
                        const isOkPt = /^(ok:|hand movement: two-hand|fabric handling: garment spread|body language: upright|video visibility: in good|work process: .*valid)/i.test(
                          pt
                        );
                        return (
                          <li key={idx} className="leading-snug flex items-start gap-1.5">
                            <span
                                className={`shrink-0 mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase ${isMismatchPt
                                    ? 'bg-rose-600 text-white'
                                    : isOkPt
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                      : 'bg-slate-700 text-slate-200'
                                  }`}
                            >
                              {isMismatchPt ? 'MISMATCH' : isOkPt ? 'VALID' : 'INFO'}
                            </span>
                            <span>{pt}</span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                      {currentFinding?.exactObservation}
                    </div>
                  )}
                </div>
              </div>

              {/* Work Process Validity & Segregation Badge */}
              {currentFinding?.workActivity && (
                <div
                  className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    currentFinding.workActivity.workValidity === 'NOT_NEEDED'
                      ? 'bg-rose-950/35 border-rose-500/60'
                      : currentFinding.workActivity.workSegregation === 'NVAR'
                        ? 'bg-amber-950/25 border-amber-400/50'
                        : 'bg-emerald-950/25 border-emerald-500/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                      Work Process Segregation
                    </div>
                    <div className="font-extrabold text-white truncate">
                      {currentFinding.workActivity.activityType}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase shrink-0 ${
                      currentFinding.workActivity.workValidity === 'NOT_NEEDED'
                        ? 'bg-rose-600 text-white'
                        : currentFinding.workActivity.workSegregation === 'NVAR'
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-emerald-500 text-slate-950'
                    }`}
                  >
                    {currentFinding.workActivity.workValidity === 'NOT_NEEDED' ? 'NOT NEEDED' : 'VALID'} •{' '}
                    {currentFinding.workActivity.workSegregation}
                  </span>
                </div>
              )}

              {/* Explicit Identified Mismatch Data Card */}
              {currentFinding?.identifiedMismatches && currentFinding.identifiedMismatches.length > 0 && (
                <div className="bg-rose-950/25 border border-rose-500/50 rounded-lg p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-rose-300">
                    <span>Identified Mismatch Data</span>
                    <span>
                      {currentFinding.identifiedMismatches.length} issue
                      {currentFinding.identifiedMismatches.length > 1 ? 's' : ''} flagged
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {currentFinding.identifiedMismatches.map((mm, idx) => (
                      <div
                        key={idx}
                        className="bg-slate-950/90 border border-slate-800 rounded px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white">{mm.category}</span>
                          <span className="text-[10px] font-mono text-amber-300">
                            {mm.area}
                            {mm.deltaPct ? ` • ${mm.deltaPct}% delta` : ''}
                          </span>
                        </div>
                        <p className="text-slate-300 mt-0.5 leading-snug">{mm.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Exact Hand-Movement Capture Telemetry Card */}
              {currentFinding?.handTelemetry && (
                <div className="bg-slate-950 border border-cyan-500/40 rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-cyan-300">
                    <span className="flex items-center gap-1">
                      <Hand className="w-3 h-3" /> Exact Hand Movement Capture
                    </span>
                    <span className="font-mono text-slate-300">
                      Symmetry {currentFinding.handTelemetry.symmetryPct}%
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2 text-[11px]">
                    {[
                      { label: 'Left Hand', data: currentFinding.handTelemetry.left },
                      { label: 'Right Hand', data: currentFinding.handTelemetry.right },
                    ].map(({ label, data }) => {
                      const statusBadge =
                        data.status === 'Off-Path'
                          ? 'bg-rose-600 text-white'
                          : data.status === 'Minor Drift'
                            ? 'bg-amber-400 text-slate-950'
                            : data.status === 'Idle'
                              ? 'bg-slate-700 text-slate-200'
                              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
                      return (
                        <div
                          key={label}
                          className="bg-slate-900 border border-slate-800 rounded-md p-2 space-y-1 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-white">{label}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${statusBadge}`}>
                              {data.status}
                            </span>
                          </div>
                          <div className="font-mono text-[10px] text-slate-300 space-y-0.5 break-words">
                            <div>
                              Pos: ({data.xPct}%, {data.yPct}%) • Ref: ({data.trainerXPct}%, {data.trainerYPct}%)
                            </div>
                            <div>
                              Drift: {data.driftX >= 0 ? '+' : ''}{data.driftX}%X, {data.driftY >= 0 ? '+' : ''}{data.driftY}%Y
                            </div>
                            <div>Motion Speed: {data.speedPct}%</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] bg-slate-900/80 border border-slate-800 rounded px-2 py-1 text-slate-300">
                    <span>
                      Pace: <strong className="text-white">{currentFinding.handTelemetry.paceLabel}</strong>
                    </span>
                    <span>
                      Focus: <strong className="text-cyan-300">{currentFinding.handTelemetry.dominantDriftSide}</strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Step & Telemetry Details */}
              <div className="grid grid-cols-2 gap-2 text-xs bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase block">Process Step</span>
                  <span className="font-bold text-white">
                    {currentFinding?.stepNumber}. {currentFinding?.stepName}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase block">AI Confidence</span>
                  <span className="font-mono font-bold text-cyan-300">
                    {Math.round((currentFinding?.confidence || 0) * 100)}%
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase block">Trainer Ref</span>
                  <span className="font-mono text-emerald-400">
                    {currentFinding?.trainerTime.toFixed(1)}s
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase block">AI Latency</span>
                  <span className="font-mono text-slate-200">{latencyMs} ms</span>
                </div>
              </div>

              {/* Side-by-Side Expected vs Actual Action */}
              <div className="space-y-2 text-xs">
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-1">
                    Trainer Standard (Expected)
                  </div>
                  <p className="text-slate-200 leading-relaxed">{currentFinding?.expectedAction}</p>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 mb-1">
                    Employee Observed (Actual)
                  </div>
                  <p className="text-slate-200 leading-relaxed">{currentFinding?.actualAction}</p>
                </div>
              </div>
            </div>

            {/* Quick Jump List of Pointed-Out Mistakes */}
            <div className="border-t border-slate-800 pt-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold uppercase text-slate-400">
                  Detected Mistakes ({mistakeHistory.length})
                </span>
                {mistakeHistory.length > 0 && (
                  <button
                    onClick={() => setShowFinalReport(true)}
                    className="text-cyan-400 hover:underline font-semibold"
                  >
                    Open Full Report →
                  </button>
                )}
              </div>

              {mistakeHistory.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Mistakes detected during playback appear here for instant 1-click replay.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {mistakeHistory.map((m) => {
                    const mTheme = STATUS_THEMES[m.color];
                    return (
                      <button
                        key={m.id}
                        onClick={() => jumpToTime(m.employeeTime)}
                        className="w-full text-left bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs transition"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${mTheme.dot}`} />
                          <span className="truncate font-semibold text-slate-200">
                            {m.mistakeHeadline}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-cyan-400 shrink-0 flex items-center gap-1">
                          {m.employeeTime.toFixed(1)}s <ArrowRight className="w-3 h-3" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* =====================================================================
            FINAL MISTAKE SUMMARY & ASSESSMENT REPORT
           ===================================================================== */}
        {showFinalReport && (
          <section className="bg-slate-900 border border-slate-700 rounded-xl p-3.5 sm:p-5 space-y-4 shadow-2xl">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                  <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="truncate">NVA-Monitoring system — AUDIT SUMMARY</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Click any row below to jump both videos straight to the mistake frame
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={isExportingPdf}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold transition"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  {isExportingPdf ? 'Generating...' : 'Export PDF'}
                </button>
                <button
                  onClick={() => setShowFinalReport(false)}
                  className="px-3 py-2 sm:py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 text-center"
                >
                  Close Summary
                </button>
              </div>
            </div>

            {mistakeHistory.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">
                No mistakes logged yet. Let the video play through Steps 1–3 to capture findings.
              </p>
            ) : (
              <>
                {/* Mobile Card View */}
                <div className="space-y-2.5 md:hidden">
                  {mistakeHistory.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => jumpToTime(item.employeeTime)}
                      className="w-full text-left bg-slate-950 hover:bg-slate-800/80 border border-slate-800 rounded-xl p-3 space-y-2 transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-xs text-cyan-400">
                          {item.employeeTime.toFixed(1)}s • Step {item.stepNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] ${
                            STATUS_THEMES[item.color].badge
                          }`}
                        >
                          {item.color}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-amber-300">
                        {item.mismatchCategory || item.mistakeHeadline}
                      </div>
                      <p className="text-xs text-slate-200 leading-snug">{item.exactObservation}</p>
                      {item.handTelemetry?.captureSummary && (
                        <p className="text-[10px] font-mono text-cyan-300 bg-slate-900/90 border border-slate-800 rounded px-2 py-1 leading-snug break-words">
                          {item.handTelemetry.captureSummary}
                        </p>
                      )}
                      <p className="text-[11px] text-emerald-300 leading-snug">
                        Standard: {item.expectedAction}
                      </p>
                    </button>
                  ))}
                </div>

                {/* Laptop / Desktop Table View */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 px-3">Timestamp</th>
                        <th className="py-2 px-3">Severity</th>
                        <th className="py-2 px-3">Process Step</th>
                        <th className="py-2 px-3">Mismatch Category</th>
                        <th className="py-2 px-3">Identified Mismatch Data</th>
                        <th className="py-2 px-3">Correct Standard Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {mistakeHistory.map((item) => (
                        <tr
                          key={item.id}
                          onClick={() => jumpToTime(item.employeeTime)}
                          className="hover:bg-slate-800/60 cursor-pointer transition"
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-cyan-400">
                            {item.employeeTime.toFixed(1)}s
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] ${
                                STATUS_THEMES[item.color].badge
                              }`}
                            >
                              {item.color}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-white">
                            {item.stepNumber}. {item.stepName}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-amber-300">
                            {item.mismatchCategory || item.mistakeHeadline}
                          </td>
                          <td className="py-2.5 px-3 text-slate-200">{item.exactObservation}</td>
                          <td className="py-2.5 px-3 text-emerald-300">{item.expectedAction}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}
        </div>

        {showKeyModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-extrabold text-white">
                    Optional Gemini AI Vision Key
                  </h3>
                </div>
                <button
                  onClick={() => setShowKeyModal(false)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Local analysis for <strong>Fabric Handling</strong>, <strong>Hand Movement</strong>,{' '}
                <strong>Body Language</strong>, <strong>Video Mismatch</strong>, and{' '}
                <strong>Visibility</strong> already runs offline automatically. Optionally enter a
                Gemini API key below to enable semantic AI vision inspection as well.
              </p>
              <input
                type="password"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                placeholder="Paste Gemini API key (optional)..."
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  onClick={() => {
                    setKeyDraft('');
                    setGeminiApiKey('');
                    try {
                      window.localStorage.removeItem('ablbl_gemini_key');
                    } catch {
                      // ignore storage errors
                    }
                    setShowKeyModal(false);
                  }}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300"
                >
                  Clear Key
                </button>
                <button
                  onClick={() => {
                    const cleaned = keyDraft.trim();
                    setGeminiApiKey(cleaned);
                    try {
                      if (cleaned) {
                        window.localStorage.setItem('ablbl_gemini_key', cleaned);
                      } else {
                        window.localStorage.removeItem('ablbl_gemini_key');
                      }
                    } catch {
                      // ignore storage errors
                    }
                    setShowKeyModal(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold"
                >
                  Save Key
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>

    {/* =======================================================================
        PRINT-ONLY ALIGNED A4 PDF REPORT
       ======================================================================= */}
    <div className="hidden print:block bg-white text-slate-900 w-full font-sans text-[11px] leading-snug">
      {/* Report Header */}
      <div className="flex items-center justify-between gap-4 border-b-2 border-slate-900 pb-3 mb-4 pdf-avoid-break">
        <div className="flex items-center gap-3">
          <div className="p-1 border border-slate-300 rounded-md bg-white shrink-0">
            <AdityaBirlaLogo className="w-12 h-12" />
          </div>
          <div>
            <h1 className="text-lg font-black tracking-tight text-slate-950">
              NVA-Monitoring system — Process &amp; Cycle Time Report
            </h1>
            <p className="text-[11px] text-slate-600">
              SOP Compliance, Ergonomics, VA / NVAR / NVA Segregation &amp; Mistake Audit
            </p>
          </div>
        </div>
        <div className="text-right text-[10px] text-slate-600 space-y-0.5 shrink-0 font-mono">
          <div>Generated: {generatedTimestamp}</div>
          <div>
            Video Duration: {formatCycleSeconds(empDuration)} ({playbackRate}x)
          </div>
          <div>
            Analysed: {formatCycleSeconds(cycleMetrics.totalSec)} ({cycleMetrics.totalFrames} frames)
          </div>
        </div>
      </div>

      {/* Working Conditions Strip */}
      <div className="grid grid-cols-3 gap-2.5 mb-4 pdf-avoid-break">
        <div className="border border-slate-300 rounded-lg p-2.5 bg-slate-50">
          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
            Visibility &amp; Light
          </div>
          <div className="text-[11px] font-bold text-slate-900 mt-0.5">
            {currentFinding?.workingConditions?.lighting || 'Good Working Condition'}
          </div>
        </div>
        <div className="border border-slate-300 rounded-lg p-2.5 bg-slate-50">
          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
            Ergonomics
          </div>
          <div className="text-[11px] font-bold text-slate-900 mt-0.5">
            {currentFinding?.workingConditions?.ergonomics || 'Balanced'}
          </div>
        </div>
        <div className="border border-slate-300 rounded-lg p-2.5 bg-slate-50">
          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
            Safety / QC
          </div>
          <div className="text-[11px] font-bold text-slate-900 mt-0.5">
            {currentFinding?.workingConditions?.safety || 'Verified'}
          </div>
        </div>
      </div>

      {/* 4-Column Aligned KPI Summary */}
      <div className="grid grid-cols-4 gap-2.5 mb-4 pdf-avoid-break">
        <div className="border border-emerald-300 bg-emerald-50/50 rounded-lg p-3 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9px] font-extrabold uppercase text-emerald-800">
              Value-Added Time (VA)
            </span>
            <span className="text-[10px] font-mono font-bold text-emerald-800">
              {formatCycleSeconds(cycleMetrics.vaSec)}
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-slate-950 tabular-nums">
            {cycleMetrics.vaPct}%
          </div>
          <div className="h-1.5 w-full bg-emerald-100 rounded-full overflow-hidden">
            <div className="h-full bg-emerald-600" style={{ width: `${cycleMetrics.vaPct}%` }} />
          </div>
          <p className="text-[9px] text-slate-600">Exact match with Trainer standard</p>
        </div>

        <div className="border border-amber-300 bg-amber-50/50 rounded-lg p-3 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9px] font-extrabold uppercase text-amber-800">
              Necessary NVA (NVAR)
            </span>
            <span className="text-[10px] font-mono font-bold text-amber-800">
              {formatCycleSeconds(cycleMetrics.nvarSec)}
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-slate-950 tabular-nums">
            {cycleMetrics.nvarPct}%
          </div>
          <div className="h-1.5 w-full bg-amber-100 rounded-full overflow-hidden">
            <div className="h-full bg-amber-500" style={{ width: `${cycleMetrics.nvarPct}%` }} />
          </div>
          <p className="text-[9px] text-slate-600">Handling, reach &amp; setup adjustments</p>
        </div>

        <div className="border border-rose-300 bg-rose-50/50 rounded-lg p-3 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9px] font-extrabold uppercase text-rose-800">
              Non-Value-Added (NVA)
            </span>
            <span className="text-[10px] font-mono font-bold text-rose-800">
              {formatCycleSeconds(cycleMetrics.nvaSec)}
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-slate-950 tabular-nums">
            {cycleMetrics.nvaPct}%
          </div>
          <div className="h-1.5 w-full bg-rose-100 rounded-full overflow-hidden">
            <div className="h-full bg-rose-600" style={{ width: `${cycleMetrics.nvaPct}%` }} />
          </div>
          <p className="text-[9px] text-slate-600">Mistakes, creasing &amp; deviations</p>
        </div>

        <div className="border border-cyan-300 bg-cyan-50/50 rounded-lg p-3 flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[9px] font-extrabold uppercase text-cyan-900">
              Trainer Match Score
            </span>
            <span className="text-[10px] font-mono font-bold text-cyan-900">
              {cycleMetrics.totalFrames} fr
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-slate-950 tabular-nums">
            {cycleMetrics.trainerMatchScore}%
          </div>
          <div className="h-1.5 w-full bg-cyan-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-cyan-600"
              style={{ width: `${cycleMetrics.trainerMatchScore}%` }}
            />
          </div>
          <p className="text-[9px] text-slate-600 font-mono">
            Cycle: {formatCycleSeconds(cycleMetrics.totalSec)} ({cycleMetrics.totalFrames} frames)
          </p>
        </div>
      </div>

      {/* Cycle Time Segregation Bar & Legend */}
      <div className="border border-slate-300 rounded-lg p-3.5 mb-4 space-y-2.5 pdf-avoid-break">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <div>
            <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-950">
              Cycle Time Segregation (VA vs. NVAR vs. NVA Waste)
            </h2>
            <p className="text-[10px] text-slate-600">
              Proportional breakdown of operator time during video inspection
            </p>
          </div>
          <span className="text-[10px] font-mono font-bold text-slate-700">
            Total: {formatCycleSeconds(cycleMetrics.totalSec)}
          </span>
        </div>

        {cycleMetrics.totalFrames === 0 ? (
          <div className="border border-dashed border-slate-300 rounded p-3 text-center text-[10px] text-slate-500">
            No playback frames analyzed yet. Start video playback in Live Video Monitor to populate segregation data.
          </div>
        ) : (
          <div className="h-6 w-full bg-slate-100 rounded border border-slate-300 overflow-hidden flex">
            {cycleMetrics.vaPct > 0 && (
              <div
                style={{ width: `${cycleMetrics.vaPct}%` }}
                className="h-full bg-emerald-500 flex items-center justify-center text-[10px] font-extrabold text-white"
              >
                {cycleMetrics.vaPct >= 10 ? `VA ${cycleMetrics.vaPct}%` : ''}
              </div>
            )}
            {cycleMetrics.nvarPct > 0 && (
              <div
                style={{ width: `${cycleMetrics.nvarPct}%` }}
                className="h-full bg-amber-400 flex items-center justify-center text-[10px] font-extrabold text-slate-950"
              >
                {cycleMetrics.nvarPct >= 10 ? `NVAR ${cycleMetrics.nvarPct}%` : ''}
              </div>
            )}
            {cycleMetrics.nvaPct > 0 && (
              <div
                style={{ width: `${cycleMetrics.nvaPct}%` }}
                className="h-full bg-rose-600 flex items-center justify-center text-[10px] font-extrabold text-white"
              >
                {cycleMetrics.nvaPct >= 10 ? `NVA ${cycleMetrics.nvaPct}%` : ''}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 text-[10px]">
          <div className="border border-slate-200 rounded p-2 bg-slate-50">
            <div className="font-bold text-emerald-800">
              VA — Value-Added ({cycleMetrics.vaPct}% • {formatCycleSeconds(cycleMetrics.vaSec)})
            </div>
            <div className="text-slate-600 mt-0.5">
              Direct transformation matching Trainer standard
            </div>
          </div>
          <div className="border border-slate-200 rounded p-2 bg-slate-50">
            <div className="font-bold text-amber-800">
              NVAR — Necessary NVA ({cycleMetrics.nvarPct}% • {formatCycleSeconds(cycleMetrics.nvarSec)})
            </div>
            <div className="text-slate-600 mt-0.5">
              Setup, inspection, reach &amp; minor adjustment
            </div>
          </div>
          <div className="border border-slate-200 rounded p-2 bg-slate-50">
            <div className="font-bold text-rose-800">
              NVA — Waste ({cycleMetrics.nvaPct}% • {formatCycleSeconds(cycleMetrics.nvaSec)})
            </div>
            <div className="text-slate-600 mt-0.5">
              Deviations, rework, mishandling &amp; idle delays
            </div>
          </div>
        </div>
      </div>

      {/* Step-by-Step VA / NVAR / NVA Breakdown Table */}
      <div className="border border-slate-300 rounded-lg p-3.5 mb-4 pdf-avoid-break">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2 mb-2.5">
          <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-950">
            Step-by-Step VA / NVAR / NVA Breakdown
          </h2>
          <span className="text-[10px] font-mono text-slate-600">
            {cycleMetrics.indexedSteps.length} / {PROCESS_STEPS.length} Steps Indexed
          </span>
        </div>

        {cycleMetrics.indexedSteps.length === 0 ? (
          <p className="text-[10px] text-slate-500 py-2 text-center">
            No indexed steps yet. Upload Trainer &amp; Employee videos and start playback.
          </p>
        ) : (
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                <th className="py-1.5 px-2 text-left font-extrabold">Process Step</th>
                <th className="py-1.5 px-2 text-right font-extrabold w-16">Frames</th>
                <th className="py-1.5 px-2 text-right font-extrabold w-20">Cycle Time</th>
                <th className="py-1.5 px-2 text-right font-extrabold w-24 text-emerald-800">VA</th>
                <th className="py-1.5 px-2 text-right font-extrabold w-24 text-amber-800">NVAR</th>
                <th className="py-1.5 px-2 text-right font-extrabold w-24 text-rose-800">NVA</th>
                <th className="py-1.5 px-2 text-center font-extrabold w-20">Primary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {cycleMetrics.indexedSteps.map((step) => (
                <tr key={step.stepNumber} className="pdf-avoid-break">
                  <td className="py-2 px-2 align-top">
                    <div className="font-bold text-slate-900">
                      Step {step.stepNumber}: {step.stepName}
                    </div>
                    {step.expectedAction && (
                      <div className="text-[9px] text-slate-500 mt-0.5">{step.expectedAction}</div>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right font-mono align-top">{step.frames}</td>
                  <td className="py-2 px-2 text-right font-mono font-bold align-top">
                    {formatCycleSeconds(step.totalSec)}
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-emerald-800 align-top">
                    {step.vaPct}% ({formatCycleSeconds(step.vaSec)})
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-amber-800 align-top">
                    {step.nvarPct}% ({formatCycleSeconds(step.nvarSec)})
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-rose-800 align-top">
                    {step.nvaPct}% ({formatCycleSeconds(step.nvaSec)})
                  </td>
                  <td className="py-2 px-2 text-center align-top">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                        step.dominant === 'VA'
                          ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                          : step.dominant === 'NVAR'
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-rose-100 text-rose-900 border border-rose-300'
                      }`}
                    >
                      {step.dominant}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Detected Mistakes Audit Summary Table */}
      <div className="border border-slate-300 rounded-lg p-3.5 mb-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2 mb-2.5">
          <h2 className="text-xs font-extrabold uppercase tracking-wide text-slate-950">
            Audit Summary — Detected Deviations &amp; Mistakes
          </h2>
          <span className="text-[10px] font-mono text-slate-600">
            {mistakeHistory.length} issue{mistakeHistory.length === 1 ? '' : 's'} logged
          </span>
        </div>

        {mistakeHistory.length === 0 ? (
          <p className="text-[10px] text-slate-500 py-2 text-center">
            No mistakes or deviations recorded for this inspection cycle.
          </p>
        ) : (
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                <th className="py-1.5 px-2 text-left font-extrabold w-16">Time</th>
                <th className="py-1.5 px-2 text-center font-extrabold w-16">Severity</th>
                <th className="py-1.5 px-2 text-left font-extrabold w-28">Process Step</th>
                <th className="py-1.5 px-2 text-left font-extrabold w-28">Category</th>
                <th className="py-1.5 px-2 text-left font-extrabold">Observed Deviation</th>
                <th className="py-1.5 px-2 text-left font-extrabold">Standard Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {mistakeHistory.map((item) => (
                <tr key={item.id} className="pdf-avoid-break">
                  <td className="py-2 px-2 font-mono font-bold text-slate-900 align-top">
                    {item.employeeTime.toFixed(1)}s
                  </td>
                  <td className="py-2 px-2 text-center align-top">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                        item.color === 'RED'
                          ? 'bg-rose-100 text-rose-900 border border-rose-300'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}
                    >
                      {item.color}
                    </span>
                  </td>
                  <td className="py-2 px-2 font-semibold text-slate-900 align-top">
                    {item.stepNumber}. {item.stepName}
                  </td>
                  <td className="py-2 px-2 font-bold text-slate-800 align-top">
                    {item.mismatchCategory || item.mistakeHeadline}
                  </td>
                  <td className="py-2 px-2 text-slate-700 align-top">{item.exactObservation}</td>
                  <td className="py-2 px-2 text-emerald-900 align-top">{item.expectedAction}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Report Footer */}
      <div className="border-t border-slate-300 pt-2 flex items-center justify-between text-[9px] text-slate-500">
        <span>NVA-Monitoring system • Process Compliance, Ergonomics &amp; Mismatch Detection</span>
        <span>A4 Formatted Export</span>
      </div>
    </div>
    </>
  );
}

