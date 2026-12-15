// Uniform A4 practice paper. Dimensions are in points, measured from the top left.
export const sheet = {width:595,height:842,image:[0,0,595,842] as const}
function ruledPage() {
  return Array.from({length:17},(_,i)=>{
    const top=90+41*i
    return [top,top+8.5,top+17,top+25.5]
  })
}
export const grids=[ruledPage(),ruledPage()]
