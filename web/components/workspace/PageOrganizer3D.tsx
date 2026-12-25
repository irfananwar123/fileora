"use client";

import { useState } from "react";
import { Reorder, motion } from "framer-motion";
import { RotateCw, Trash2 } from "lucide-react";

export type PageItem = { id: string; src: string; label?: string; rotation?: number };

export default function PageOrganizer3D({ pages, onChange }: { pages: PageItem[]; onChange: (next: PageItem[]) => void }) {
  const [items, setItems] = useState<PageItem[]>(pages);

  const sync = (next: PageItem[]) => { setItems(next); onChange(next); };
  const rotate = (id: string) => sync(items.map((p) => p.id === id ? { ...p, rotation: ((p.rotation || 0) + 90) % 360 } : p));
  const remove = (id: string) => sync(items.filter((p) => p.id !== id));

  return (
    <Reorder.Group axis="x" values={items} onReorder={sync} className="page-org3d" as="div">
      {items.map((p) => (
        <Reorder.Item key={p.id} value={p} className="page-org3d__item" as="div" whileDrag={{ scale: 1.06, rotateZ: 2, boxShadow: "0 18px 35px rgba(0,0,0,0.18)" }}>
          <motion.div className="page-org3d__thumb" style={{ rotate: p.rotation || 0 }} whileHover={{ boxShadow: "0 12px 24px rgba(0,0,0,0.10)" }}>
            <img src={p.src} alt={p.label || "Page"} />
          </motion.div>
          <div className="page-org3d__bar">
            <span>{p.label || "Page"}</span>
            <div className="page-org3d__actions">
              <button type="button" className="icon-btn" aria-label="Rotate" onClick={() => rotate(p.id)}><RotateCw size={14} /></button>
              <button type="button" className="icon-btn" aria-label="Delete" onClick={() => remove(p.id)}><Trash2 size={14} /></button>
            </div>
          </div>
        </Reorder.Item>
      ))}
    </Reorder.Group>
  );
}
