// Two articulated segments connect the eyes, hips and tail. Both pictures
// follow the same joint positions throughout a switch, including a reversal.
const motionWarp = (() => {
  function bone(a, b) {
    return {
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      length: Math.hypot(b.x - a.x, b.y - a.y),
    };
  }
  function arc(a, b) {
    return Math.atan2(Math.sin(b - a), Math.cos(b - a));
  }
  function joint(parent, a, b, t) {
    const angle = a.angle + arc(a.angle, b.angle) * t;
    const length = a.length + (b.length - a.length) * t;
    return {
      x: parent.x + Math.cos(angle) * length,
      y: parent.y + Math.sin(angle) * length,
    };
  }
  function skeleton(face, a, b, t) {
    face.hip = joint(face, bone(a, a.hip), bone(b, b.hip), t);
    face.tip = joint(face.hip, bone(a.hip, a.tip), bone(b.hip, b.tip), t);
  }
  // Sample a smoothly weighted inverse deformation on a small mesh. Mapping
  // into a regular output grid avoids holes when the pet bends sharply.
  function mapper(src, dst) {
    const spine = bone(dst, dst.hip);
    const sourceSpine = bone(src, src.hip);
    const bodyAngle = arc(spine.angle, sourceSpine.angle);
    const tailAngle = arc(bone(dst, dst.tip).angle, bone(src, src.tip).angle);
    // A radial twist preserves the order of all points on each ring. This
    // matters during an inversion, where independently pulling landmarks
    // can fold the mesh and draw the same ear or paw twice.
    const tailBend = Math.max(-0.52, Math.min(0.52, arc(bodyAngle, tailAngle)));
    const faceScale = src.width / dst.width;
    const bodyScale = Math.min(
      faceScale * 1.18,
      Math.max(
        faceScale * 0.85,
        sourceSpine.length / Math.max(1, spine.length),
      ),
    );
    const hipRadius = Math.max(38, spine.length);
    const tailRadius = Math.max(hipRadius + 32, bone(dst, dst.tip).length);
    function smooth(x) {
      const t = Math.max(0, Math.min(1, x));
      return t * t * (3 - 2 * t);
    }
    return (x, y) => {
      const dx = x - dst.x,
        dy = y - dst.y,
        radius = Math.hypot(dx, dy);
      const torso = smooth(radius / hipRadius);
      const tail = smooth((radius - hipRadius) / (tailRadius - hipRadius));
      const angle = bodyAngle * (0.68 + 0.32 * torso) + tailBend * tail;
      const scale = faceScale + (bodyScale - faceScale) * torso;
      const c = Math.cos(angle) * scale,
        s = Math.sin(angle) * scale;
      return { x: src.x + c * dx - s * dy, y: src.y + s * dx + c * dy };
    };
  }
  function imageAt(ctx, image, src, dst, w, h) {
    // Closely matched skeletons need only a single transform.
    const s = dst.width / src.width;
    let deviation = 0;
    for (const key of ["hip", "tip"])
      deviation += Math.hypot(
        dst[key].x - dst.x - (src[key].x - src.x) * s,
        dst[key].y - dst.y - (src[key].y - src.y) * s,
      );
    if (deviation < 2) {
      ctx.translate(dst.x, dst.y);
      ctx.scale(s, s);
      ctx.translate(-src.x, -src.y);
      ctx.drawImage(image, 0, 0, w, h);
      return;
    }
    const map = mapper(src, dst);
    const step = 20;
    // Clip each mapped triangle independently. The tiny overlap on its
    // edges removes anti-alias cracks between adjacent triangles.
    function triangle(a, b, c, x, y, dx, dy) {
      const ux = b.x - a.x,
        uy = b.y - a.y,
        vx = c.x - a.x,
        vy = c.y - a.y;
      const det = ux * vy - uy * vx;
      if (Math.abs(det) < 0.001) return;
      const m11 = (dx * vy) / det,
        m21 = (-dx * vx) / det,
        m12 = (-dy * uy) / det,
        m22 = (dy * ux) / det;
      ctx.save();
      ctx.beginPath();
      const ex = Math.sign(dx) * 0.55,
        ey = Math.sign(dy) * 0.55;
      ctx.moveTo(x - ex, y - ey);
      ctx.lineTo(x + dx + 2 * ex, y - ey);
      ctx.lineTo(x - ex, y + dy + 2 * ey);
      ctx.closePath();
      ctx.clip();
      ctx.transform(
        m11,
        m12,
        m21,
        m22,
        x - m11 * a.x - m21 * a.y,
        y - m12 * a.x - m22 * a.y,
      );
      // Limit drawing to the source rectangle touched by this triangle.
      const l = Math.max(0, Math.min(a.x, b.x, c.x) - 3),
        t = Math.max(0, Math.min(a.y, b.y, c.y) - 3);
      const rw = Math.min(w, Math.max(a.x, b.x, c.x) + 3) - l,
        rh = Math.min(h, Math.max(a.y, b.y, c.y) + 3) - t;
      if (rw > 0 && rh > 0)
        ctx.drawImage(
          image,
          (l * image.width) / w,
          (t * image.height) / h,
          (rw * image.width) / w,
          (rh * image.height) / h,
          l,
          t,
          rw,
          rh,
        );
      ctx.restore();
    }
    function row(y) {
      const nodes = [];
      for (let x = 0; x < w + step; x += step) nodes.push(map(x, y));
      return nodes;
    }
    let upper = row(0);
    for (let y = 0; y < h; y += step) {
      const lower = row(y + step);
      for (let i = 0; i < upper.length - 1; i++) {
        const x = i * step;
        triangle(upper[i], upper[i + 1], lower[i], x, y, step, step);
        triangle(
          lower[i + 1],
          lower[i],
          upper[i + 1],
          x + step,
          y + step,
          -step,
          -step,
        );
      }
      upper = lower;
    }
  }
  return { skeleton, imageAt };
})();
