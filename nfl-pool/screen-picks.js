// Picks: the grid of your four over every game, and Compare, the same grid with one more entry.
// A stub left by the foundation build: the screen is registered and draws nothing yet. See BUILD-NOTES.md.
import {screen} from './parts.js?v=1'

function boot(){
  screen(['picks','compare'],(scene,view)=>{})
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
