import {Drawing} from '../../studio/Preview'
import * as React from 'react';
import type { DeckModel, SlideModel, TextShapeModel } from '../../pptx/deck';
import { EMU_PER_POINT } from '../../pptx/deck';

export interface SlideCanvasProps {
  readonly deck: DeckModel;
  readonly slide: SlideModel;
  readonly width: number;
}

/**
 * Draws one slide from the parsed model.
 *
 * Everything is positioned in EMU-derived pixels against a logical canvas the
 * width of the slide, so the drawing scales with the panel instead of assuming
 * a projector.
 */
export function SlideCanvas({ deck, slide, width }: SlideCanvasProps): React.ReactElement {
  const scale = width / deck.slideWidthEmu;
  const height = (deck.slideHeightEmu / deck.slideWidthEmu) * width;
  const pointsPerSlide = deck.slideWidthEmu / EMU_PER_POINT;
  const pixelsPerPoint = pointsPerSlide > 0 ? width / pointsPerSlide : 1;

  return (
    <div
      className="dshtl-slide"
      style={{ width, height, background: slide.background }}
      role="img"
      aria-label={slide.title.length > 0 ? `第 ${slide.number} 页：${slide.title}` : `第 ${slide.number} 页`}
    >
      {slide.shapes.map((shape, index) =>
        shape.kind === 'image' ? (
          <div key={index} data-coach-id={shape.motionId} style={{position:'absolute',left:shape.x*scale,top:shape.y*scale,width:shape.w*scale,height:shape.h*scale}}>
            <div style={{position:'absolute',inset:0,overflow:'hidden',transform:'rotate('+(shape.rotation??0)+'deg) scale('+(shape.flipH?-1:1)+','+(shape.flipV?-1:1)+')'}}>
              <img className="dshtl-slide-image" src={shape.src} alt={shape.alt} draggable={false}
                style={{maxWidth:'none',maxHeight:'none',left:shape.crop?-100*shape.crop.left/shape.crop.width+'%':0,
                  top:shape.crop?-100*shape.crop.top/shape.crop.height+'%':0,
                  width:100/(shape.crop?.width??1)+'%',height:100/(shape.crop?.height??1)+'%'}}/>
            </div>
          </div>
        ) : shape.unavailable ? null : shape.chart ? (
          <svg key={index} viewBox="0 0 1080 520" style={{position:'absolute',left:shape.x*scale,top:shape.y*scale,
            width:shape.w*scale,height:shape.h*scale,background:'white'}}>
            <Drawing items={[{...shape.chart,id:shape.motionId}]}/>
          </svg>
        ) : shape.rows ? (
          <div key={index} data-coach-id={shape.motionId} data-office-text="" style={{position:'absolute',left:shape.x*scale,top:shape.y*scale,width:shape.w*scale,height:shape.h*scale,overflow:'hidden'}}>
            <table style={{tableLayout:'fixed',borderCollapse:'collapse',width:'100%',height:'100%',background:'white',color:'#192e33',
              fontSize:Math.min(14*pixelsPerPoint,shape.h*scale/shape.rows.length*.6)}}>
              <tbody>{shape.rows.map((row,i)=><tr key={i}>{row.map((value,j)=><td key={j} style={{border:'1px solid #b9cacc',
                whiteSpace:'pre-wrap',overflowWrap:'anywhere',lineHeight:1.15,fontWeight:i===0?700:400}}>{value}</td>)}</tr>)}</tbody>
            </table>
          </div>
        ) : (
          <TextBlock
            key={`text-${index}`}
            shape={shape}
            scale={scale}
            pixelsPerPoint={pixelsPerPoint}
            defaultColor={deck.defaultTextColor}
          />
        ),
      )}
    </div>
  );
}

interface TextBlockProps {
  readonly shape: TextShapeModel;
  readonly scale: number;
  readonly pixelsPerPoint: number;
  readonly defaultColor: string;
}

function TextBlock({ shape, scale, pixelsPerPoint, defaultColor }: TextBlockProps): React.ReactElement {
  const justify =
    shape.anchor === 'center' ? 'center' : shape.anchor === 'bottom' ? 'flex-end' : 'flex-start';

  return (
    <div
      data-coach-id={shape.motionId} className="dshtl-slide-text"
      style={{
        left: shape.x * scale,
        top: shape.y * scale,
        width: shape.w * scale,
        height: shape.h * scale,
        justifyContent: justify,
      }}
    >
      {shape.paragraphs.map((paragraph, paragraphIndex) => (
        <p
          key={paragraphIndex} data-office-text="" data-coach-id={shape.motionId&&shape.motionId+'-p'+(paragraph.sourceIndex??paragraphIndex)}
          style={{
            textAlign: paragraph.align,
            paddingLeft: paragraph.level > 0 ? `${paragraph.level * 0.85}em` : undefined,
          }}
        >
          {paragraph.bullet ? '•\u00a0' : null}
          {paragraph.runs.map((run, runIndex) => (
            <span
              key={runIndex}
              style={{
                fontSize: Math.max(1, (run.sizePt ?? shape.defaultSizePt) * pixelsPerPoint),
                fontWeight: run.bold === true ? 700 : undefined,
                fontStyle: run.italic === true ? 'italic' : undefined,
                color: run.color ?? defaultColor,
                fontFamily: run.font?JSON.stringify(run.font)+', "PingFang SC", sans-serif':undefined,
                lineHeight: 1.2,
              }}
            >
              {run.text}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}
