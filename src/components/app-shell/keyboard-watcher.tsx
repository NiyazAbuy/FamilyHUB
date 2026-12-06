"use client";

import { useEffect } from "react";

// Keyboard height above which the on-screen keyboard counts as open.
const KEYBOARD_PX = 150;

// Marks <html data-keyboard="open"> while a phone's on-screen keyboard covers
// the page (the visual viewport shrinks), so the bottom navigation can step
// aside without jerking the page (globals.css).
export function KeyboardWatcher() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      const open = window.innerHeight - viewport.height > KEYBOARD_PX;
      if (open) root.dataset.keyboard = "open";
      else delete root.dataset.keyboard;
    };
    viewport.addEventListener("resize", update);
    update();
    return () => {
      viewport.removeEventListener("resize", update);
      delete root.dataset.keyboard;
    };
  }, []);
  return null;
}
