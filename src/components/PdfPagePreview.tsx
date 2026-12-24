import React from 'react';
import type { PreviewShape } from '../services/pdfPreview';

/** First page of the sample quote, drawn from the shapes recorded by the real PDF generator (millimetres). Without a label it is a decorative thumbnail of the upper part. */
export const PdfPagePreview: React.FC<{ shapes: PreviewShape[]; label?: string }> = ({ shapes, label }) => (
  <svg className="pdf-style__page" viewBox={label ? '0 0 210 297' : '0 0 210 190'} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
    {shapes.map((shape, index) => {
      switch (shape.kind) {
        case 'rect': return <rect key={index} x={shape.x} y={shape.y} width={shape.width} height={shape.height} shapeRendering="crispEdges"
          fill={shape.fill ?? 'none'} stroke={shape.stroke ?? 'none'} strokeWidth={shape.line} />;
        case 'line': return <line key={index} x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} stroke={shape.stroke} strokeWidth={shape.line} />;
        case 'image': return <image key={index} href={shape.href} x={shape.x} y={shape.y} width={shape.width} height={shape.height} preserveAspectRatio="none" />;
        case 'text': return <text key={index} x={shape.x} y={shape.y} fontSize={shape.size} fill={shape.color} textAnchor={shape.anchor}
          className={shape.serif ? 'pdf-style__serif' : undefined} fontWeight={shape.bold ? (shape.serif ? 700 : 600) : 400}
          fontStyle={shape.italic ? 'italic' : undefined} textLength={shape.width} lengthAdjust="spacingAndGlyphs">{shape.text}</text>;
      }
    })}
  </svg>
);
