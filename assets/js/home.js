(() => {
  const intro = document.getElementById('intro');
  const scene = document.getElementById('scene');
  const text = scene.querySelector('.together');
  const hello = document.getElementById('hello');
  const header = document.getElementById('site-header');
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // Progress of p between a and b, eased, clamped to 0..1
  const ease = (p, a, b) => {
    const t = Math.min(1, Math.max(0, (p - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  const show = (el, opacity) => {
    el.style.opacity = opacity;
    el.style.visibility = opacity > 0 ? 'visible' : 'hidden';
  };

  // Timeline, as fractions of the intro's scroll distance:
  //   0    - .04  Earth alone
  //   .04  - .40  moonscape rises, Earth recedes into the distance
  //   .30  - .44  "We're in this together" fades in
  //   .44  - .68  hold, while the moonscape climbs to fill the bottom third
  //   .68  - .82  scene fades to black
  //   .84  - .96  nav and greeting fade in
  const render = () => {
    const p = Math.min(1, Math.max(0, scrollY / (intro.offsetHeight - innerHeight)));
    const moving = !still.matches;

    scene.style.setProperty('--rise', moving ? .8 * ease(p, .04, .40) + .2 * ease(p, .40, .68) : 1);
    scene.style.setProperty('--lift', moving ? ease(p, .06, .42) : ease(p, .04, .05));
    // Most of the shrinking happens as the Moon rises; it keeps drifting away during the hold
    const scale = moving ? 1 - .56 * ease(p, .04, .42) - .08 * ease(p, .40, .70) : 1 - .56 * ease(p, .04, .05);
    scene.style.setProperty('--scale', scale);
    Earth.setScale(scale);
    scene.querySelector('.moon').style.opacity = moving ? 1 : ease(p, .05, .30);
    text.style.opacity = ease(p, .30, .44);
    const fade = 1 - ease(p, .68, .82);
    show(scene, fade);
    Earth.setVisible(fade > 0);

    const arrive = ease(p, .84, .96);
    show(hello, arrive);
    show(header, arrive);
  };

  addEventListener('scroll', render, { passive: true });
  addEventListener('resize', render);
  still.addEventListener('change', render);
  render();
})();
