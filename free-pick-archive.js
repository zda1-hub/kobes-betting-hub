const form=document.querySelector('[data-archive-search]');
if(form){
  const items=[...document.querySelectorAll('.archive-list article')];
  const filter=()=>{
    const query=form.elements.term.value.toLowerCase().trim().split(/\s+/);
    let count=0;
    for(const item of items){
      const text=item.textContent.toLowerCase();
      item.hidden=!query.every(part=>text.includes(part));
      if(!item.hidden)count++;
    }
    form.querySelector('output').textContent=count===0?'No matches. Try a player or stat.':count+' of '+items.length+' picks';
  };
  form.addEventListener('submit',event=>event.preventDefault());
  form.addEventListener('input',filter);
  filter();
}
