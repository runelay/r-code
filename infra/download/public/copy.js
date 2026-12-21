const state = document.getElementById("state");
document.getElementById("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText("curl -fsSL https://rcode.runelay.com/install | sh");
    state.textContent = "Copiado";
  } catch {
    state.textContent = "Selecione e copie";
  }
  setTimeout(() => {
    state.textContent = "Copiar";
  }, 2000);
});
