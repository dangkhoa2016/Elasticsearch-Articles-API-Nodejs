// Original, fictional demo text. No external corpus, network calls or dependencies.
const fs = require("node:fs");
const path = require("node:path");
function generate(out) {
  if (!out || !path.isAbsolute(out)) throw Error("Supply an absolute empty output directory");
  if (fs.readdirSync(out).length) throw Error("Output directory must be empty");
  const topics = [
   ["Software Engineering","transactional search indexing","a durable pending queue","a failed index write","compare the database record with the search projection",36],
   ["Artificial Intelligence","model evaluation","a held-out evaluation set","an ambiguous classification","review errors by category before changing the model",36],
   ["Web Development","accessible navigation","keyboard focus management","a hidden mobile control","walk through every route using only the keyboard",36],
   ["Databases","relational integrity","foreign-key constraints","an orphaned relation","check the transaction boundary and parent records",36],
   ["Cybersecurity","session management","short-lived scoped sessions","an expired session","verify that protected data is cleared after sign-out",36],
   ["Open Source","maintainer collaboration","small reproducible examples","an unclear issue report","document a minimal example and expected behavior",35],
   ["Cloud Computing","service reliability","bounded request timeouts","an interrupted connection","compare the failure response with recovery logs",35],
   ["Environmental Science","wetland restoration","seasonal water-level observations","an unexpected dry period","compare observations across several seasons",30],
   ["Energy","community energy planning","a demand schedule","a peak-load mismatch","inspect the load curve before changing capacity",30],
   ["Astronomy","night-sky observation","a consistent observation log","a cloudy observation window","record visibility and repeat the observation",30],
   ["Biology","pollinator gardens","a flowering calendar","a gap in flowering periods","compare visits across different planting combinations",30],
   ["Climate","urban shade planning","surface temperature measurements","a heat-exposed walkway","compare shaded and unshaded locations at similar times",30],
   ["Business","inventory planning","a rolling stock forecast","a stock discrepancy","compare recorded movement against physical inventory",38],
   ["Economics","local market research","a consistent price basket","a missing observation","explain missing data before comparing price changes",38],
   ["Finance","household budget planning","a spending category ledger","an irregular expense","separate recurring obligations from one-time purchases",37],
   ["Entrepreneurship","product discovery","structured customer interviews","conflicting feedback","separate observed needs from proposed solutions",37],
   ["Health","community wellness planning","a participation diary","a missed activity session","review barriers to participation without making medical claims",30],
   ["Food","community kitchen operations","a seasonal ingredient plan","an unavailable ingredient","compare preparation options and clearly label allergens",30],
   ["Lifestyle","daily organization","a weekly task board","an unfinished task","review priorities and simplify the next schedule",30],
   ["Fitness","recreation program planning","an activity attendance log","an uneven attendance pattern","ask participants about scheduling and accessibility",30],
   ["Education","classroom project design","a peer feedback rubric","an unclear assignment","compare student questions with the stated learning objective",34],
   ["Libraries","catalog discovery","descriptive subject headings","a difficult catalog search","compare alternative terms and improve descriptions",33],
   ["Learning","language practice","a spaced review notebook","a frequently missed phrase","repeat the phrase in a different context",33],
   ["Culture","community exhibitions","a collection interpretation guide","an unclear exhibit label","invite visitors to describe what the label communicates",34],
   ["Music","ensemble rehearsal","a rehearsal annotation sheet","an inconsistent entrance","rehearse the transition slowly before repeating the section",33],
   ["Design","public information design","a visual hierarchy checklist","a confusing sign","compare comprehension of two layouts",33],
   ["Travel","walking itinerary design","a route accessibility survey","an unexpected path closure","identify an alternative route and update the map",40],
   ["Geography","neighborhood mapping","a shared landmark inventory","an outdated location marker","verify the location against a new observation",40],
   ["Sports","community sports scheduling","a facility booking calendar","an overlapping reservation","compare capacity and publish a clear schedule",25],
   ["Outdoor Recreation","trail maintenance planning","a trail condition log","a damaged trail surface","document conditions and choose a suitable maintenance window",25]
  ];
  const approaches = [
   ["Planning","The fictional team begins by defining a narrow objective and assigning responsibilities."],
   ["Field notes","The participants record observations in a shared notebook instead of relying on memory."],
   ["Review","A reviewer compares the expected result with the records and identifies gaps."],
   ["Pilot study","The team tries the approach on a small demonstration before expanding it."],
   ["Troubleshooting","A simulated interruption gives the group an opportunity to examine its assumptions."],
   ["Workshop","Participants discuss alternative approaches and agree on a clear next step."],
   ["Follow-up","The group returns to its original plan to assess what changed and what remains uncertain."],
   ["Case study","An invented case illustrates how a simple process can support more consistent decisions."]
  ];
  const settings = ["Northbridge","Cedar Hollow","Maple Crossing","Harborfield","Silver Meadow","River Lantern","Juniper Vale"];
  const first = ["Avery","Briar","Cameron","Devon","Ellis","Finley","Gray","Hayden","Indigo","Jules","Kai","Lane","Morgan","Nico","Oakley","Parker","Quinn","Reese","Sage","Taylor"];
  const last = ["Alderbrook","Birchvale","Cloudmere","Dawnfield","Embercrest","Fernridge","Glenshore","Holloway","Ivorybrook","Juniperford"];
  const stamp = "2025-01-01T00:00:00.000Z";
  const authors = first.flatMap(f => last.map(l => ({first_name:f,last_name:l}))).map((a,i)=>({id:i+1,...a}));
  const categories = topics.map((t,i)=>({id:i+1,title:t[0]}));
  let state=20261214;
  function rand(n) { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) % n; }
  const articles=[], comments=[], authorships=[], links=[];
  const remarks = [
   (s,m,p,a)=>"The discussion of "+m+" makes the plan for "+s+" easier to follow. I would like to see a second example.",
   (s,m,p,a)=>"The scenario involving "+p+" is useful. How would the team document a different outcome?",
   (s,m,p,a)=>"A practical next step is to "+a+". That seems more informative than adding another checklist.",
   (s,m,p,a)=>"I appreciate that this example about "+s+" distinguishes observations from assumptions.",
   (s,m,p,a)=>"Could the group explain how it selected "+m+" and what alternatives were considered?",
   (s,m,p,a)=>"The proposed review of "+p+" needs a clear owner. Otherwise the same issue may recur.",
   (s,m,p,a)=>"This is a helpful starting point for a workshop on "+s+". I would keep the first exercise small.",
   (s,m,p,a)=>"The report would benefit from an example where "+m+" produces an inconclusive result.",
   (s,m,p,a)=>"I agree with the suggestion to "+a+". The limitations should remain visible.",
   (s,m,p,a)=>"For a follow-up on "+s+", I would compare the initial plan with the revised one."
  ];
  let pairCount=0;
  for (const [i,t] of topics.entries()) {
   const [category,subject,method,problem,action,count]=t;
   for(let k=0;k<count;k++){
    const id=articles.length+1;
    const [angle,intro]=approaches[k%approaches.length];
    const place=settings[Math.floor(k/approaches.length)];
    const date=new Date(Date.UTC(2022,0,1)+rand(1461)*86400000).toISOString().slice(0,10);
    articles.push({id,title:angle+": "+subject[0].toUpperCase()+subject.slice(1)+" in "+place,
      abstract:"An invented "+place+" project explores "+subject+" using "+method+". The example considers "+problem+" and a practical review step.",
      content:intro+" In this fictional "+place+" scenario, the participants work on "+subject+". They use "+method+" to make their decisions visible.\n\n"+
        "During the exercise, the team encounters "+problem+". Rather than treating one example as conclusive, it records the conditions and discusses alternative explanations. A suggested next step is to "+action+".\n\n"+
        "The "+angle.toLowerCase()+" concludes with a comparison between the original objective and the observed result. This invented case is intended for content management and search demonstrations; it does not report a real event or measured outcome.",
      published_on:date,shares:rand(1500),url:"https://example.invalid/demo/articles/"+id});
    const author=(id-1)%200+1;
    authorships.push({article_id:id,author_id:author});
    if(id%10<3) authorships.push({article_id:id,author_id:(author+36)%200+1});
    links.push({article_id:id,category_id:i+1},{article_id:id,category_id:(i+1+rand(29))%30+1});
    const n=id%2===1?(pairCount=rand(21)):20-pairCount;
    const remarkOffset=rand(10);
    for(let j=0;j<n;j++){
     const cid=comments.length+1;
     const message=remarks[(j+remarkOffset)%10](subject,method,problem,action);
     const suffix=[" A short example from the "+place+" "+angle.toLowerCase()+" would help.", " I would be interested in a follow-up to the "+place+" "+angle.toLowerCase()+".", " Clear documentation of the "+place+" "+angle.toLowerCase()+" would make this easier to reuse."][Math.floor(j/10)];
     comments.push({id:cid,article_id:id,body:message+suffix,user:"Demo Reader "+String(rand(1200)+1).padStart(4,"0"),user_location:"Fictional "+settings[rand(settings.length)],stars:1+rand(5),pick:rand(12)===0});
    }
   }
  }
  if(articles.length!==1000||comments.length!==10000||authorships.length!==1300||links.length!==2000) throw Error("Unexpected dataset counts");
  function jsonl(name, rows){fs.writeFileSync(path.join(out,name),rows.map(x=>JSON.stringify(x)).join("\n")+"\n",{flag:"wx"});}
  function csv(name, rows, columns){fs.writeFileSync(path.join(out,name),columns.join(",")+"\n"+rows.map(r=>columns.map(c=>r[c]).join(",")).join("\n")+"\n",{flag:"wx"});}
  jsonl("articles.jsonl",articles);
  jsonl("comments.jsonl",comments);
  csv("authors.csv",authors,["id","first_name","last_name"]);
  csv("categories.csv",categories,["id","title"]);
  csv("authorships.csv",authorships,["article_id","author_id"]);
  csv("articles_categories.csv",links,["article_id","category_id"]);
  return {articles:articles.length,authors:authors.length,categories:categories.length,comments:comments.length,authorships:authorships.length,articles_categories:links.length};
}
module.exports = generate;
if (require.main === module) {
 const args = process.argv.slice(2);
 if (args.length > 1 || (!args.length && process.env.NODE_ENV === "production")) {
  throw Error("Supply an absolute empty output directory in production; local default: datasets/synthetic/generated");
 }
 const out = args[0] || path.resolve("datasets/synthetic/generated");
 if (!args.length) {
  fs.mkdirSync(path.dirname(out), {recursive: true, mode: 0o700});
  fs.mkdirSync(out, {mode: 0o700});
 }
 console.log(JSON.stringify(generate(out)));
}
