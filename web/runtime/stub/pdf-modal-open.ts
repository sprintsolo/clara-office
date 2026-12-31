export const isModalOpen = (): boolean =>
  document.querySelector('[aria-modal="true"]:not([data-suspended], [data-suspended] *)') !== null
