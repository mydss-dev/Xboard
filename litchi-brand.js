(() => {
  const brand = window.settings?.brand;
  if (typeof brand?.name === "string" && brand.name.trim()) {
    document.title = `${brand.name.trim()} · Admin`;
  }

  if (typeof brand?.login_background === "string" && brand.login_background) {
    try {
      const image = new URL(brand.login_background);
      if (image.protocol === "https:") {
        document.documentElement.style.setProperty("--litchi-login-image", `url(${JSON.stringify(image.href)})`);
      }
    } catch {
      // The solid background stays visible if the configured URL is invalid.
    }
  }
})();
