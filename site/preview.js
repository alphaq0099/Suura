(() => {
  const tabs = Array.from(document.querySelectorAll('.shot-tab'))
  const img = document.getElementById('shot-img')
  const caption = document.getElementById('shot-caption')
  if (tabs.length > 0 && img && caption) {
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const src = tab.getAttribute('data-src')
        const alt = tab.getAttribute('data-alt')
        const text = tab.getAttribute('data-caption')
        if (!src || !alt || !text) return
        tabs.forEach((other) => {
          const active = other === tab
          other.classList.toggle('active', active)
          other.setAttribute('aria-selected', String(active))
        })
        img.src = src
        img.alt = alt
        caption.textContent = text
      })
    })
  }

  const copyBtn = document.getElementById('copy-hash')
  const hashCmd = document.getElementById('hash-cmd')
  if (copyBtn && hashCmd) {
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(hashCmd.textContent.trim())
        copyBtn.textContent = 'Copied'
        setTimeout(() => {
          copyBtn.textContent = 'Copy command'
        }, 1600)
      } catch {
        copyBtn.textContent = 'Select & copy'
      }
    })
  }
})()
