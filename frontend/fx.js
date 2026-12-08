// Noor Foods page effects: 3D card tilt, glass header on scroll, scroll reveals.

(() => {
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;

  // ----- Glass header once the page scrolls -----
  const header = document.querySelector(".site-header");
  const onScroll = () => header && header.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // ----- Reveal [data-reveal] blocks as they scroll into view -----
  const reveals = document.querySelectorAll("[data-reveal]");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    reveals.forEach(node => node.classList.add("is-visible"));
  } else {
    const observer = new IntersectionObserver(
      entries =>
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }),
      { threshold: 0.12 },
    );
    reveals.forEach(node => observer.observe(node));
  }

  // ----- 3D tilt on any [data-tilt] element (works for cards added later too) -----
  if (reduceMotion || !finePointer) return;

  let active = null;

  function reset(card) {
    card.classList.remove("is-tilting");
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--ry", "0deg");
  }

  document.addEventListener("pointermove", event => {
    const card = event.target instanceof Element ? event.target.closest("[data-tilt]") : null;
    if (active && active !== card) reset(active);
    active = card;
    if (!card) return;

    const box = card.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    const strength = Number(card.dataset.tilt) || 10; // max degrees

    card.classList.add("is-tilting");
    card.style.setProperty("--rx", `${((0.5 - y) * strength).toFixed(2)}deg`);
    card.style.setProperty("--ry", `${((x - 0.5) * strength).toFixed(2)}deg`);
    card.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
    card.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
  });

  document.addEventListener("pointerout", event => {
    if (!event.relatedTarget && active) {
      reset(active);
      active = null;
    }
  });
})();
