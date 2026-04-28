(function(){
  var D=document.getElementById('graph-data');
  if(!D){document.getElementById('panel-content').innerHTML='<p style="color:#f85149">Error: missing #graph-data element</p>';return;}
  var DATA=JSON.parse(D.textContent);
  var ALL_NODES=DATA.nodes,ALL_EDGES=DATA.edges;
  var cy=null,currentFocus=DATA.startId;
  var MAX_SECONDARY=8;

  function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
  function findNode(id){for(var i=0;i<ALL_NODES.length;i++)if(ALL_NODES[i].id===id)return ALL_NODES[i];return null;}

  function getNeighborhood(centerId){
    var visited=new Set([centerId]),nodeIds=new Set([centerId]),edges=[];
    for(var i=0;i<ALL_EDGES.length;i++){
      var e=ALL_EDGES[i],next=e.source===centerId?e.target:e.target===centerId?e.source:null;
      if(next&&!visited.has(next)){visited.add(next);nodeIds.add(next);edges.push(e);}
    }
    if(nodeIds.size<=MAX_SECONDARY+1)return{nodes:Array.from(nodeIds),edges:edges};
    return{nodes:Array.from(nodeIds),edges:edges};
  }

  function makeElements(hood){
    var nodes=[];for(var j=0;j<hood.nodes.length;j++){var n=findNode(hood.nodes[j]);
      if(n)nodes.push({data:{id:n.id,label:n.title.length>25?n.title.slice(0,23)+'...':n.title,title:n.title,tags:n.tags,access:n.access_count,slug:n.slug,isFocus:n.id===currentFocus,grabbable:false}});}
    var edges=[];for(var m=0;m<hood.edges.length;m++)edges.push({data:{source:hood.edges[m].source,target:hood.edges[m].target,relation:hood.edges[m].relation}});
    return{nodes:nodes,edges:edges};
  }

  function getLayout(nodeCount){
    if(nodeCount>30)return{name:'circle',animate:true,animationDuration:300,radius:Math.min(280,nodeCount*12),spacingFactor:1.1};
    return{name:'cose',animate:true,animationDuration:400,fitPadding:40,nodeRepulsion:120000,idealEdgeLength:80,edgeElasticity:0.2,gravity:0.8,numIter:1500,randomize:false,nodeDimensionsIncludeLabels:true};
  }

  var STYLES=[
    {selector:'node',style:{'label':'data(label)','font-size':'9px',color:'#c9d1d9','text-valign':'center','text-halign':'center','text-wrap':'ellipsis','text-max-width':'120px','width':'mapData(access,[3,10,30,35])','height':'mapData(access,[3,10,30,35])','border-width':1,'border-opacity':0.6,'cursor':'pointer'}},
    {selector:'node[?isFocus]',style:{'background-color':'#58a6ff','border-color':'#79c0ff','border-width':3,color:'#fff','font-weight':'bold','width':45,'height':45,'font-size':'11px'}},
    {selector:'node[!isFocus]',style:{'background-color':'#3182ce','border-color':'#58a6ff'}},
    {selector:'edge',style:{'width':1,'line-color':'#4a5568','target-arrow-color':'#4a5568','target-arrow-shape':'triangle','curve-style':'bezier','opacity':0.4,'arrow-scale':0.7}},
    {selector:'edge[relation = "preceded_by"]',style:{'line-color':'#d29922','target-arrow-color':'#d29922','line-style':'dashed','opacity':0.7}},
    {selector:'edge[relation = "extracted_from"]',style:{'line-color':'#bc8cff','target-arrow-color':'#bc8cff','opacity':0.5}},
    {selector:'node:active',style:{'overlay-color':'#58a6ff','overlay-padding':8}}
  ];

  function renderGraph(focusId){
    if(currentFocus===focusId&&cy)return;
    currentFocus=focusId;
    var hood=getNeighborhood(focusId);
    var els=makeElements(hood);
    if(cy){cy.destroy();cy=null;}
    cy=cytoscape({container:document.getElementById('cy'),elements:els,style:STYLES,layout:getLayout(els.nodes.length),minZoom:0.1,maxZoom:5,wheelSensitivity:0.2,userZoomingEnabled:true,userPanningEnabled:true});
    cy.on('tap','node',function(evt){
      var id=evt.target().id();
      if(id!==currentFocus)renderGraph(id);else showDetail(id);
    });
    cy.on('tap',function(e){if(e.target===cy)showDetail(currentFocus);});
    showDetail(focusId);
  }

  function showDetail(nodeId){
    var node=findNode(nodeId);if(!node)return;
    var incoming=[],outgoing=[];
    for(var y=0;y<ALL_EDGES.length;y++){if(ALL_EDGES[y].target===nodeId)incoming.push(ALL_EDGES[y]);if(ALL_EDGES[y].source===nodeId)outgoing.push(ALL_EDGES[y]);}
    var panel=document.getElementById('panel-content');
    var h='<div class="panel-node"><h3><a href="'+esc(node.slug)+'.html">'+esc(node.title)+'</a></h3>';
    h+='<div class="panel-tags">';
    for(var t=0;t<node.tags.length;t++)h+='<span class="tag">'+esc(node.tags[t])+'</span>';
    h+='</div>';
    h+='<p class="panel-preview">'+esc(node.content)+(node.content.length>=300?'...':'')+'</p>';
    h+='<div class="panel-meta"><span>'+node.access+' views</span><span>'+node.created+'</span></div>';
    if(incoming.length>0){h+='<div class="panel-section"><h4>&#x2B05; Referenced by ('+incoming.length+')</h4>';
      for(var s=0;s<incoming.length;s++){var src=findNode(incoming[s].source);
        if(src)h+='<a href="#" data-goto="'+src.id+'">'+esc(src.title)+'</a> ';}
      h+='</div>';}
    if(outgoing.length>0){h+='<div class="panel-section"><h4>&#x27A1; References ('+outgoing.length+')</h4>';
      for(var o=0;o<outgoing.length;o++){var tgt=findNode(outgoing[o].target);
        if(tgt)h+='<a href="#" data-goto="'+tgt.id+'">'+esc(tgt.title)+'</a> <small>'+esc(outgoing[o].relation)+'</small><br>';}
      h+='</div>'}
    h+='</div>';
    panel.innerHTML=h;
    var links=panel.querySelectorAll('[data-goto]');
    for(var l=0;l<links.length;l++)(function(el){el.addEventListener('click',function(ev){ev.preventDefault();var gid=ev.currentTarget.getAttribute('data-goto');if(gid&&gid!==currentFocus)renderGraph(gid);});})(links[l]);
  }

  var searchInput=document.getElementById('node-search');
  var searchResults=document.getElementById('search-results');
  if(searchInput){
    searchInput.addEventListener('focus',function(){var q=searchInput.value.trim().toLowerCase();if(q.length>1)showSearch(q);});
    searchInput.addEventListener('input',function(){var q=searchInput.value.trim().toLowerCase();searchResults.style.display=q.length>1?'block':'none';if(q.length>1)showSearch(q);});
    searchInput.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();var f=searchResults.querySelector('.search-result');if(f){f.click();searchResults.style.display='none';searchInput.blur();}}});
    searchResults.addEventListener('click',function(e){var t=e.target.closest('.search-result');if(!t)return;e.preventDefault();var tid=t.getAttribute('data-id');if(tid){renderGraph(tid);}searchResults.style.display='none';});
    function showSearch(q){
      var matches=[];for(var mn=0;mn<ALL_NODES.length;mn++){if(ALL_NODES[mn].title.toLowerCase().indexOf(q)!==-1||ALL_NODES[mn].tags.some(function(tag){return tag.toLowerCase().indexOf(q)!==-1;}))matches.push(ALL_NODES[mn]);}
      var html='';for(var mi=0;mi<Math.min(matches.length,10);mi++)html+='<a class="search-result" href="#" data-id="'+matches[mi].id+'"><strong>'+esc(matches[mi].title)+'</strong><span>'+matches[mi].tags.slice(0,2).join(', ')+'</span></a>';
      searchResults.innerHTML=html;
    }
  }
  renderGraph(DATA.startId);
})();
