(function () {
  "use strict";

  var DATA = window.SITE_DATA || { cars: [], tracks: [] };
  function $(selector, root) { return (root || document).querySelector(selector); }
  function $all(selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); }
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // 线上发布时不存在开发机的本地目录：按钮改为下载根目录的单文件游戏。
  // 直接双击宣传页（file://）时，仍打开旁边的本地离线游戏。
  if (window.location.protocol !== "file:") {
    $all("[data-offline-link]").forEach(function (link) {
      link.href = "../index.html";
      link.setAttribute("download", "极速画布-离线版.html");
      link.innerHTML = '下载离线版 <span>↓</span>';
    });
  }

  var header = $("#siteHeader");
  var progress = $("#scrollProgress");
  var nav = $("#siteNav");
  var navToggle = $("#navToggle");
  var toTop = $("#toTop");
  var heroVisual = $(".hero-visual");
  var scrollQueued = false;

  function onScroll() {
    var y = window.scrollY || document.documentElement.scrollTop;
    header.classList.toggle("scrolled", y > 8);
    toTop.classList.toggle("show", y > 650);
    var max = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.width = (max > 0 ? Math.min(y / max, 1) * 100 : 0) + "%";
    if (heroVisual && y < window.innerHeight && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      heroVisual.style.setProperty("--parallax", Math.min(y * 0.055, 34) + "px");
    }
    scrollQueued = false;
  }
  window.addEventListener("scroll", function () {
    if (!scrollQueued) {
      scrollQueued = true;
      requestAnimationFrame(onScroll);
    }
  }, { passive: true });
  onScroll();

  navToggle.addEventListener("click", function () {
    var open = nav.classList.toggle("open");
    navToggle.setAttribute("aria-expanded", String(open));
  });
  $all("a", nav).forEach(function (link) {
    link.addEventListener("click", function () {
      nav.classList.remove("open");
      navToggle.setAttribute("aria-expanded", "false");
    });
  });
  toTop.addEventListener("click", function () { window.scrollTo({ top: 0, behavior: "smooth" }); });

  var navLinks = $all("#siteNav a");
  if ("IntersectionObserver" in window) {
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        navLinks.forEach(function (link) {
          link.classList.toggle("active", link.getAttribute("href") === "#" + entry.target.id);
        });
      });
    }, { rootMargin: "-35% 0px -55% 0px" });
    navLinks.forEach(function (link) {
      var section = $(link.getAttribute("href"));
      if (section) spy.observe(section);
    });
  }

  var revealEls = $all(".reveal");
  if ("IntersectionObserver" in window) {
    var revealer = new IntersectionObserver(function (entries, observer) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -5% 0px" });
    revealEls.forEach(function (el) { revealer.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("in"); });
  }

  $all("[data-count]").forEach(function (el) {
    var target = parseInt(el.getAttribute("data-count"), 10) || 0;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.textContent = target;
      return;
    }
    var start = null;
    function countUp(time) {
      if (!start) start = time;
      var p = Math.min((time - start) / 900, 1);
      el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(countUp);
    }
    requestAnimationFrame(countUp);
  });

  var carTabs = $("#carTabs");
  var carStage = $("#carStage");
  var activeCar = 0;
  var carTimer;

  carTabs.innerHTML = DATA.cars.map(function (car, index) {
    return '<button class="car-tab' + (index === 0 ? " active" : "") + '" type="button" role="tab" aria-selected="' + (index === 0) + '" data-car="' + index + '">' +
      '<span>' + String(index + 1).padStart(2, "0") + '</span><b>' + esc(car.name) + "</b><small>" + esc(car.brand) + "</small></button>";
  }).join("");

  function renderCar(index) {
    var car = DATA.cars[index];
    if (!car) return;
    activeCar = index;
    $("#carBrand").textContent = car.brand;
    $("#carName").textContent = car.name;
    $("#carDescription").textContent = car.description;
    $("#carGrade").textContent = car.grade;
    $("#carNumber").textContent = String(index + 1).padStart(2, "0");
    $("#carRecommend").textContent = car.recommend;
    carStage.style.setProperty("--car-color", car.color);
    carStage.style.setProperty("--car-accent", car.accent);
    $("#carStats").innerHTML = Object.keys(car.stats).map(function (label) {
      var score = car.stats[label];
      return '<div class="stat-row"><span>' + esc(label) + '</span><div class="stat-track"><i style="width:' + (score / 11 * 100) + '%"></i></div><b>' + score + "/11</b></div>";
    }).join("");
    $all(".car-tab", carTabs).forEach(function (tab, tabIndex) {
      var selected = tabIndex === index;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
  }

  function selectCar(index, focus) {
    clearTimeout(carTimer);
    carStage.classList.add("switching");
    carTimer = setTimeout(function () {
      renderCar(index);
      carStage.classList.remove("switching");
      if (focus) $all(".car-tab", carTabs)[index].focus();
    }, 120);
  }

  $all(".car-tab", carTabs).forEach(function (tab) {
    tab.addEventListener("click", function () { selectCar(Number(tab.getAttribute("data-car"))); });
    tab.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      var delta = event.key === "ArrowRight" ? 1 : -1;
      selectCar((activeCar + delta + DATA.cars.length) % DATA.cars.length, true);
    });
  });
  renderCar(0);

  var trackList = $("#trackList");
  var trackSearch = $("#trackSearch");
  var trackHint = $("#trackHint");
  var trackEmpty = $("#trackEmpty");
  var trackState = { category: "全部", query: "" };

  function renderTracks() {
    var query = trackState.query.toLowerCase();
    var rows = DATA.tracks.filter(function (track) {
      if (trackState.category !== "全部" && track.category !== trackState.category) return false;
      return !query || (track.name + track.subtitle + track.category).toLowerCase().indexOf(query) > -1;
    });
    trackList.innerHTML = rows.map(function (track) {
      var number = DATA.tracks.indexOf(track) + 1;
      return '<article class="track-row"><span class="track-index">' + String(number).padStart(2, "0") + '</span>' +
        '<div><h3>' + esc(track.name) + '</h3><p>' + esc(track.subtitle) + '</p></div>' +
        '<span class="track-category">' + esc(track.category) + '</span><span class="track-arrow" aria-hidden="true">↗</span></article>';
    }).join("");
    trackEmpty.hidden = rows.length !== 0;
    trackHint.textContent = "当前显示 " + rows.length + " 条精选赛道" + (trackState.category === "全部" ? "" : " · " + trackState.category);
  }

  $all(".chip", $("#trackFilters")).forEach(function (chip) {
    chip.addEventListener("click", function () {
      trackState.category = chip.getAttribute("data-filter");
      $all(".chip", $("#trackFilters")).forEach(function (item) { item.classList.toggle("active", item === chip); });
      renderTracks();
    });
  });
  var searchTimer;
  trackSearch.addEventListener("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      trackState.query = trackSearch.value.trim();
      renderTracks();
    }, 100);
  });
  renderTracks();
})();
