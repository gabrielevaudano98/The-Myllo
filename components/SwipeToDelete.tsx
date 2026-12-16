import React, { useState, useRef, MouseEvent, TouchEvent } from 'react';
import { Trash2 } from 'lucide-react';

interface SwipeToDeleteProps {
  children: React.ReactNode;
  onDelete: () => void;
  className?: string;
}

const SWIPE_THRESHOLD = 60; // pixels to swipe to trigger delete reveal

export const SwipeToDelete: React.FC<SwipeToDeleteProps> = ({ children, onDelete, className }) => {
  const [translateX, setTranslateX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const startX = useRef(0);
  const currentX = useRef(0);
  const itemRef = useRef<HTMLDivElement>(null);
  const hasMoved = useRef(false);

  const handleSwipeStart = (clientX: number) => {
    startX.current = clientX;
    currentX.current = clientX;
    hasMoved.current = false;
    setIsSwiping(true);
    if (itemRef.current) {
      itemRef.current.style.transition = 'none';
    }
  };

  const handleSwipeMove = (clientX: number) => {
    if (!isSwiping) return;
    currentX.current = clientX;
    const diff = currentX.current - startX.current;

    if (Math.abs(diff) > 5) {
      hasMoved.current = true;
    }

    // Only allow swiping left, and cap it
    if (diff < 0) {
      setTranslateX(Math.max(diff, -SWIPE_THRESHOLD * 2));
    }
  };

  const handleSwipeEnd = () => {
    if (!isSwiping) return;
    setIsSwiping(false);
    
    if (itemRef.current) {
      itemRef.current.style.transition = 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)';
    }

    if (translateX < -SWIPE_THRESHOLD) {
      // Snap open
      setTranslateX(-80); 
    } else {
      // Snap closed
      setTranslateX(0);
    }
  };
  
  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => handleSwipeStart(e.clientX);
  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => handleSwipeMove(e.clientX);
  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => handleSwipeStart(e.touches[0].clientX);
  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => handleSwipeMove(e.touches[0].clientX);

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onDelete();
    setTranslateX(0);
  };
  
  // Prevent click event on the swiped item if it moved
  const handleClickCapture = (e: React.MouseEvent) => {
    if (hasMoved.current) {
      e.preventDefault();
      e.stopPropagation();
      // Snap it back if it was a small drag but not enough to reveal
      if(translateX !== -80) {
        setTranslateX(0);
      }
    }
  };

  return (
    <div className={`relative overflow-hidden ${className || ''}`}>
      {/* Delete Action Button (behind the item) */}
      <div 
        className="absolute top-0 right-0 h-full flex items-center justify-center z-0"
        aria-hidden="true"
      >
        <button
          onClick={handleDeleteClick}
          className="bg-red-600 text-white h-full w-20 flex items-center justify-center transition-colors hover:bg-red-700"
          tabIndex={translateX < -SWIPE_THRESHOLD ? 0 : -1} // Make it focusable only when visible
        >
          <Trash2 size={24} />
        </button>
      </div>

      {/* Swipable Content */}
      <div
        ref={itemRef}
        className="relative w-full z-10"
        style={{ transform: `translateX(${translateX}px)`, touchAction: 'pan-y' }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleSwipeEnd}
        onMouseLeave={handleSwipeEnd}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleSwipeEnd}
        onClickCapture={handleClickCapture}
      >
        {children}
      </div>
    </div>
  );
};
