/*
 * Rotating Earth: a sphere drawn in one WebGL2 fragment shader, no libraries.
 * The still image underneath is this globe's first frame. It stays visible while
 * the maps load, when WebGL is unavailable, and for visitors who prefer reduced motion.
 */
window.Earth = (() => {
  const SECONDS_PER_TURN = 80;
  const START_LONGITUDE = 18; // degrees east, facing the viewer at first

  const canvas = document.getElementById('globe');
  const holder = canvas.parentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let gl, uniforms, scale = 1, visible = true, ready = false, loading = false;
  let turned = 0, last = 0, frame = 0;

  const VERTEX = `#version 300 es
    in vec2 at;
    void main() { gl_Position = vec4(at, 0.0, 1.0); }`;

  const FRAGMENT = `#version 300 es
    precision highp float;
    uniform sampler2D surface, clouds;
    uniform float size, scale, longitude;
    out vec4 color;
    const float PI = 3.14159265;
    const float LATITUDE = 0.16;           // view from slightly north of the equator
    const float ROLL = 0.41;               // Earth's 23.4 degree axial tilt
    const vec3 SUN = vec3(-0.46, 0.30, 0.84);

    void main() {
      vec2 p = (gl_FragCoord.xy / size * 2.0 - 1.0) / (scale * 0.96);
      float r = length(p);
      float pixel = 2.0 / (size * scale * 0.96);
      vec3 sun = normalize(SUN);

      vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r * r)));
      vec2 q = mat2(cos(ROLL), sin(ROLL), -sin(ROLL), cos(ROLL)) * p;
      float y = q.y * cos(LATITUDE) + n.z * sin(LATITUDE);
      float z = n.z * cos(LATITUDE) - q.y * sin(LATITUDE);
      float u = (longitude + atan(q.x, z)) / (2.0 * PI) + 0.5;
      float v = 0.5 - asin(clamp(y, -1.0, 1.0)) / PI;

      // Unwrap the derivatives where u jumps a full turn, which would otherwise show as a seam
      vec2 uv = vec2(u, v), dx = dFdx(uv), dy = dFdy(uv);
      dx.x -= round(dx.x);
      dy.x -= round(dy.x);

      vec3 ground = pow(textureGrad(surface, uv, dx, dy).rgb, vec3(2.0)) * 1.75 + vec3(0.0, 0.004, 0.014);
      float cloud = smoothstep(0.04, 0.85, textureGrad(clouds, uv, dx, dy).r);
      vec3 lit = mix(ground, vec3(0.93, 0.95, 0.98), cloud * 0.94);

      float day = smoothstep(-0.12, 0.85, dot(n, sun));
      float rim = pow(1.0 - n.z, 2.6);
      lit = mix(lit, vec3(0.20, 0.45, 0.95), rim * 0.62) * (day * 1.08 + 0.006);
      lit = pow(clamp(lit, 0.0, 1.0), vec3(1.0 / 2.2));

      float disc = 1.0 - smoothstep(1.0 - pixel, 1.0 + pixel, r);
      float sunward = smoothstep(-0.3, 0.8, dot(normalize(vec3(p, 0.001)), sun));
      float air = exp(-max(r - 1.0, 0.0) * 75.0) * 0.5 * sunward;
      air *= 1.0 - smoothstep(1.02, 1.04, r);
      vec3 glow = vec3(0.35, 0.6, 1.0) * air * (1.0 - disc);
      color = vec4(lit * disc + glow, max(disc, air * (1.0 - disc)));
    }`;

  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };

  const loadImage = async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image;
  };

  const texture = (unit, image) => {
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameteri(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  };

  const resize = () => {
    const size = Math.round(holder.offsetWidth * Math.min(devicePixelRatio || 1, 2));
    if (canvas.width !== size) canvas.width = canvas.height = size;
  };

  const draw = () => {
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(uniforms.size, canvas.width);
    gl.uniform1f(uniforms.scale, scale);
    // Earth turns eastward, so the longitude facing us decreases
    gl.uniform1f(uniforms.longitude, START_LONGITUDE * Math.PI / 180 - turned * 2 * Math.PI);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const tick = now => {
    // Cap the step so returning to the tab doesn't make the globe jump
    turned = (turned + Math.min(now - last, 100) / 1000 / SECONDS_PER_TURN) % 1;
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  };

  // Run only while the globe is on screen and motion is welcome
  const update = () => {
    const run = ready && visible && !still.matches;
    holder.classList.toggle('live', ready && !still.matches);
    if (run && !frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    } else if (!run && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };

  const start = async () => {
    if (loading || ready || still.matches) return;
    loading = true;
    try {
      gl = gl || canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
      if (!gl) return;
      const [surface, clouds] = await Promise.all([
        loadImage('assets/img/space/earth-surface.jpg'),
        loadImage('assets/img/space/earth-clouds.jpg'),
      ]);
      const program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const at = gl.getAttribLocation(program, 'at');
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
      uniforms = {};
      for (const name of ['surface', 'clouds', 'size', 'scale', 'longitude']) uniforms[name] = gl.getUniformLocation(program, name);
      texture(0, surface);
      texture(1, clouds);
      gl.uniform1i(uniforms.surface, 0);
      gl.uniform1i(uniforms.clouds, 1);
      draw();
      ready = true;
      update();
    } catch (error) {
      console.warn('Rotating Earth unavailable, showing the still image.', error);
    } finally {
      loading = false;
    }
  };

  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); ready = false; update(); });
  canvas.addEventListener('webglcontextrestored', start);
  still.addEventListener('change', () => { start(); update(); });
  start();

  return {
    setScale(value) { scale = value; },
    setVisible(value) { if (value !== visible) { visible = value; update(); } },
  };
})();
