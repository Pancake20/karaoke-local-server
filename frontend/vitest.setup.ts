if (typeof window !== 'undefined') {
  window.scrollTo = () => {};
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      return this.style?.display === 'none' ? 0 : 100;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      return this.style?.display === 'none' ? 0 : 40;
    },
  });
}
