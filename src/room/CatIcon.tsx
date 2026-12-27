// Stands left of a kitty's name. Give it a label where nothing else says the player is a kitty.
export function CatIcon({ label }: { label?: string }) {
  return (
    <svg
      className="cat-icon"
      viewBox="0 0 24 24"
      focusable="false"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <path d="M4.8 2.6 7.3 5.1H10.9L13.4 2.6V8.3C13.4 9.7 12.9 10.6 12 11.2 15.6 12.6 17.2 15.8 17.2 21.2H6.8C7.8 17.6 7.6 14.2 6.2 11.2 5.3 10.6 4.8 9.7 4.8 8.3Z" />
      <path d="M17.2 21.2C21.4 21.2 22.6 16.6 19.6 14.2" />
    </svg>
  )
}
