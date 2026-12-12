// Original fictional demo content. No external corpus, runtime AI or network access.
const fs = require("node:fs");
const path = require("node:path");

// Five categories per editorial group; ten distinct subjects per category.
// Each category has a domain-specific review method, not a random unrelated tag.
const catalog = [
  ["Software Engineering", "review code changes, execution traces and regression fixtures", [
    ["N+1 queries", "Compare query counts for a collection rendered with lazy loading and an eager-loading alternative"], ["BM25 ranking", "Examine how term frequency, document length and inverse document frequency can affect result ordering"],
    ["transaction rollback", "Trace an aborted write and identify which changes remain visible after the transaction ends"], ["REST API responses", "Compare status codes and response bodies for successful requests, invalid input and missing resources"],
    ["idempotent imports", "Use a stable source identifier and demonstrate what happens when the same import is submitted twice"], ["integration tests", "Exercise the boundary between the database and HTTP layer with a small controlled fixture"],
    ["modular monoliths", "Identify module responsibilities and dependencies before introducing a separate network service"], ["dependency injection", "Pass a replaceable collaborator into a service so failure behavior can be tested explicitly"],
    ["event ordering", "Compare event identifiers and processing order when two related changes arrive close together"], ["error boundaries", "Distinguish expected validation failures from unexpected internal exceptions"],
  ]],
  ["Artificial Intelligence", "separate training examples from evaluation evidence and report failure cases", [
    ["machine learning", "Compare a simple baseline with a trained classifier on a held-out set"], ["large language models", "Measure prompt and output token counts separately when comparing text generation workloads"],
    ["retrieval augmented generation", "Compare retrieved passages with the question and identify unsupported statements in a generated answer"], ["model evaluation", "Separate per-category error counts from aggregate accuracy"],
    ["prompt design", "Compare instructions with examples and identify ambiguous constraints"], ["image embeddings", "Compare nearest-neighbor results for image pairs whose visual appearance differs"],
    ["speech synthesis", "Compare text normalization, prosody and waveform duration using the same input"], ["fine tuning", "Distinguish training configuration from the evaluation data used to judge adaptation"],
    ["inference latency", "Measure time to first token separately from subsequent generation speed"], ["dataset leakage", "Check whether repeated examples or near duplicates cross the train and test boundary"],
  ]],
  ["Databases", "inspect query plans, constraints and transaction boundaries before changing indexes", [
    ["database performance", "Inspect an execution plan and count unnecessary scans before adding an index"], ["SQLite journaling", "Compare the role of the rollback journal and write-ahead log under a controlled transaction"],
    ["PostgreSQL indexes", "Choose a candidate index by examining predicates and ordering in a representative query"], ["foreign key integrity", "Attempt a relation with a missing parent inside an isolated database fixture"],
    ["query optimization", "Compare the rows examined by equivalent filtered queries"], ["schema migration", "Record a reversible schema change and verify the data migration on a small copy"],
    ["connection pooling", "Compare connection checkout time and query execution time under a bounded workload"], ["database backups", "Restore an isolated copy and verify table counts rather than relying on backup completion alone"],
    ["isolation levels", "Compare what two transactions can observe under the chosen isolation rules"], ["data normalization", "Separate repeated attributes into a relation and verify that the join preserves meaning"],
  ]],
  ["Cloud Computing", "compare deployment logs, resource budgets and recovery procedures", [
    ["container deployment", "Record the build revision, runtime arguments and health check results for a container"], ["Docker images", "Compare image layers and distinguish build dependencies from runtime dependencies"],
    ["serverless functions", "Identify which state persists between separate function invocations"], ["persistent storage", "Verify which paths survive process replacement and which belong to the ephemeral filesystem"],
    ["load balancing", "Compare healthy backend selection with a failed health check"], ["service discovery", "Trace service names and endpoint discovery across an isolated network"],
    ["cold starts", "Measure initialization separately from warm request processing"], ["observability", "Correlate request identifiers with bounded timing metrics and sanitized errors"],
    ["capacity planning", "Compare expected concurrency with resource limits and a measured workload"], ["disaster recovery", "Restore configuration and state independently and record recovery prerequisites"],
  ]],
  ["Cybersecurity", "define the trust boundary and use isolated authorized test fixtures", [
    ["session management", "Check expiry, logout and restart behavior using a disposable authorized account"], ["password hashing", "Compare salt uniqueness, work factors and verification behavior without exposing passwords"],
    ["TLS certificates", "Inspect host identity and certificate trust rather than disabling verification"], ["access control", "Map allowed actions for reader, editor and administrator roles"],
    ["audit logging", "Record method, status and duration while excluding secrets and raw request bodies"], ["credential rotation", "Plan overlapping validity and revocation for a controlled replacement credential"],
    ["input validation", "Exercise boundary values, malformed objects and unexpected fields"], ["dependency scanning", "Review dependency versions against a scoped advisory list and record dispositions"],
    ["security headers", "Verify response headers against the application's actual browser requirements"], ["phishing awareness", "Compare simulated warning examples and teach how to verify a message independently"],
  ]],
  ["Physics", "state assumptions, units and measurement uncertainty before interpreting observations", [
    ["wave interference", "Compare the spacing of maxima when two wave sources are combined"], ["optical refraction", "Trace how the direction of a light ray changes at an interface"],
    ["thermal conduction", "Compare heat transfer through samples with different thicknesses under similar conditions"], ["momentum conservation", "Track momentum before and after a controlled interaction"],
    ["electric circuits", "Compare voltage and current readings with a simple circuit diagram"], ["magnetic fields", "Record field direction around a known reference orientation"],
    ["fluid dynamics", "Compare flow behavior at two points in a simple channel"], ["quantum states", "Distinguish a modeled state from the outcome of a specified measurement"],
    ["acoustic resonance", "Compare sound response across frequencies and identify a resonant peak"], ["friction forces", "Compare motion with different contact materials under otherwise similar conditions"],
  ]],
  ["Astronomy", "record observation time, sky conditions and instrument settings", [
    ["night sky observation", "Compare observing notes with visibility and time recorded consistently"], ["lunar phases", "Use a calendar of observations to distinguish appearance from illumination geometry"],
    ["stellar spectra", "Compare labeled absorption features with a reference spectrum"], ["planetary orbits", "Represent orbital position with a consistent time coordinate"],
    ["meteor showers", "Record the observation window and avoid comparing unequal viewing durations"], ["galaxy classification", "Compare visible morphology using a clearly defined classification rubric"],
    ["telescope alignment", "Verify reference stars and repeat the alignment procedure"], ["light pollution", "Compare visibility from two locations while noting weather and time"],
    ["solar activity", "Distinguish safe indirect observation from unsupported interpretations"], ["exoplanet transits", "Compare a hypothetical light curve with a baseline and note alternative explanations"],
  ]],
  ["Biology", "compare controlled observations and document the limits of the sample", [
    ["pollinator gardens", "Record which flowers receive visits at different points in the season"], ["cell membranes", "Compare a membrane diagram with the role of selective transport"],
    ["plant germination", "Record germination conditions and distinguish viable seeds from failed trials"], ["microbial diversity", "Compare samples collected with the same method and avoid unsupported species identifications"],
    ["habitat connectivity", "Map potential connections between habitats and record barriers"], ["bird migration", "Compare observation dates with a consistent species identification method"],
    ["soil organisms", "Record sample depth and moisture before comparing soil observations"], ["photosynthesis", "Compare light exposure and growth conditions without inferring unsupported rates"],
    ["population sampling", "Distinguish a sampled area from a whole population estimate"], ["ecosystem succession", "Document the sequence of observable changes after a simulated disturbance"],
  ]],
  ["Mathematics", "define the variables and verify a small counterexample before generalizing", [
    ["graph theory", "Represent relationships as nodes and edges and compare two possible paths"], ["probability distributions", "Compare a distribution's shape and spread rather than only its mean"],
    ["linear algebra", "Check a matrix operation on a small explicit example"], ["Bayesian inference", "Update a prior probability with a hypothetical observation and inspect assumptions"],
    ["numerical integration", "Compare approximation error as the step size changes"], ["optimization problems", "State the objective and constraints before comparing candidate solutions"],
    ["combinatorics", "Count arrangements using a small enumerable case"], ["geometry proofs", "Identify the assumptions used in a geometric argument"],
    ["time series", "Compare a trend with periodic variation before fitting a model"], ["statistical sampling", "Compare a sampling frame with the population it is intended to describe"],
  ]],
  ["Chemistry", "record sample labels, safe handling procedures and measurement conditions", [
    ["acid base indicators", "Compare indicator color changes using a documented safe reference"], ["water hardness", "Compare hardness readings with the stated measurement units"],
    ["polymer properties", "Compare flexibility and durability of labeled material samples"], ["crystal formation", "Record the conditions under which a sample develops visible crystals"],
    ["solution concentration", "Track the distinction between amount of solute and total solution volume"], ["reaction rates", "Compare observations under controlled temperature conditions"],
    ["material corrosion", "Record surface condition and exposure history before comparing samples"], ["chromatography", "Compare separated components with a consistent reference"],
    ["chemical equilibrium", "Explain how a hypothetical change affects a balanced system qualitatively"], ["green chemistry", "Compare material and waste considerations for alternative safe procedures"],
  ]],
  ["Entrepreneurship", "document customer needs, test assumptions and compare alternatives", [
    ["product discovery", "Separate customer problems from proposed product features"], ["customer interviews", "Ask about recent behavior before asking for opinions on a hypothetical solution"],
    ["market validation", "Compare demand evidence with assumptions about a target audience"], ["business models", "Map costs, revenue sources and customer value in a fictional business"],
    ["prototype testing", "Define a task for a prototype and record where participants become confused"], ["founder collaboration", "Clarify responsibilities and document unresolved decisions among fictional partners"],
    ["pricing experiments", "Compare response to price options without inventing conversion results"], ["customer retention", "Distinguish repeat purchases from one-time signups in an example cohort"],
    ["service design", "Map touchpoints and identify where responsibility changes between teams"], ["launch planning", "Identify release prerequisites and a fallback plan for an invented launch"],
  ]],
  ["Management", "clarify ownership, constraints and observable delivery outcomes", [
    ["project planning", "Map dependencies and milestones before estimating delivery dates"], ["team communication", "Compare written handover notes with the actual information needed by a new participant"],
    ["decision records", "Record a decision, alternatives and the evidence that would justify revisiting it"], ["risk registers", "Assign an owner and a review date to each identified risk"],
    ["resource allocation", "Compare workload assumptions with available staff time"], ["meeting facilitation", "Define an agenda and distinguish decisions from discussion notes"],
    ["performance feedback", "Use observable examples rather than personality labels in fictional feedback"], ["change management", "Identify affected workflows and document a reversible transition"],
    ["knowledge transfer", "Prepare a reproducible walkthrough for a task known by only one participant"], ["process improvement", "Compare cycle times for two defined process steps without inventing measured results"],
  ]],
  ["Marketing", "distinguish audience research from campaign attribution and avoid unsupported claims", [
    ["content strategy", "Map article themes to audience questions and editorial objectives"], ["audience segmentation", "Compare the criteria used to divide an audience into useful groups"],
    ["brand positioning", "Describe the difference between a product claim and its supporting evidence"], ["email campaigns", "Compare subject lines and consent requirements in a fictional mailing exercise"],
    ["search marketing", "Map search terms to relevant landing content without promising rankings"], ["customer journeys", "Trace stages from discovery to support and identify unanswered questions"],
    ["campaign measurement", "Distinguish observed clicks from inferred campaign effectiveness"], ["landing pages", "Compare page structure and accessibility before attributing outcomes to copy"],
    ["editorial calendars", "Plan publishing dates around capacity and recurring audience needs"], ["community engagement", "Separate meaningful discussion from raw interaction counts"],
  ]],
  ["Operations", "compare process logs, queue times and inventory discrepancies", [
    ["inventory planning", "Reconcile a stock movement record with a physical count in a hypothetical warehouse"], ["supply chain visibility", "Track a shipment handoff and identify missing status information"],
    ["warehouse layout", "Compare walking distances and picking locations using a simplified floor plan"], ["quality assurance", "Describe a repeatable inspection with explicit acceptance criteria"],
    ["demand forecasting", "Compare expected demand with available inventory under a stated scenario"], ["supplier evaluation", "Compare delivery reliability and quality records using common criteria"],
    ["shift scheduling", "Check staffing coverage and handover times against expected demand"], ["order fulfillment", "Trace an order from allocation through packing and dispatch"],
    ["process bottlenecks", "Identify the step where work accumulates and distinguish waiting from processing"], ["service reliability", "Compare incident recovery steps with the documented service procedure"],
  ]],
  ["E-commerce", "inspect the purchase journey and validate inventory and transaction records", [
    ["product catalogs", "Compare product attributes and search filters using a small example catalog"], ["shopping carts", "Trace cart changes across add, remove and quantity update actions"],
    ["checkout accessibility", "Check form labels, keyboard navigation and clear error messages"], ["order tracking", "Map order status changes to customer-visible messages"],
    ["returns workflows", "Distinguish a return request from approval, receipt and refund"], ["payment reconciliation", "Compare an order ledger with a hypothetical payment settlement record"],
    ["product recommendations", "Compare relevance criteria and avoid claiming personalized accuracy without data"], ["customer support", "Classify support requests by issue and route them to an appropriate owner"],
    ["delivery options", "Compare pickup and delivery constraints with explicit timing assumptions"], ["marketplace listings", "Check completeness of title, description, category and availability fields"],
  ]],
  ["Economics", "define the comparison basket and distinguish correlation from causation", [
    ["interest rates", "Compare hypothetical borrowing costs under two stated interest-rate assumptions"], ["inflation measurement", "Build a small example basket and compare changes with consistent weights"],
    ["labor markets", "Separate job openings, employment and participation in a fictional comparison"], ["local market research", "Compare prices collected at equivalent times and note unavailable observations"],
    ["price elasticity", "Compare demand changes under stated price assumptions without implying measured causality"], ["public spending", "Distinguish allocated funds from actual expenditure in an illustrative ledger"],
    ["trade flows", "Compare origin and destination classifications in invented trade records"], ["productivity growth", "Distinguish output per hour from changes in total output"],
    ["housing supply", "Compare housing availability with construction and occupancy assumptions"], ["economic indicators", "Distinguish leading indicators from observations describing an earlier period"],
  ]],
  ["Banking", "trace transaction records and distinguish operational controls from financial advice", [
    ["payment clearing", "Trace a hypothetical transfer from initiation to clearing and settlement"], ["bank reconciliation", "Compare entries in an illustrative bank statement with a matching ledger"],
    ["account statements", "Check opening balance, transactions and closing balance for consistency"], ["credit risk", "Compare hypothetical repayment assumptions with explicit risk limitations"],
    ["cash management", "Distinguish cash availability from expected inflows in a fictional business"], ["branch services", "Compare service hours and accessibility needs for branch visitors"],
    ["digital banking", "Check navigation, authentication and account visibility in an invented workflow"], ["transaction monitoring", "Compare alert criteria against fictional transaction records"],
    ["deposit products", "Distinguish product terms and access restrictions in an illustrative comparison"], ["customer verification", "Review document requirements and privacy considerations for an example account"],
  ]],
  ["Investment", "compare assumptions, fees and risk exposures in hypothetical examples", [
    ["portfolio diversification", "Compare hypothetical exposures across different asset categories"], ["bond duration", "Compare how illustrative bond prices respond to a change in yield assumptions"],
    ["index tracking", "Compare a hypothetical fund return with its stated benchmark over the same period"], ["market volatility", "Describe variability separately from an expected return in a fictional series"],
    ["asset allocation", "Compare allocation percentages with a stated investment objective and time horizon"], ["valuation methods", "Compare two valuation assumptions without presenting a security recommendation"],
    ["risk tolerance", "Distinguish willingness to accept risk from capacity to absorb a hypothetical loss"], ["fund expenses", "Compare stated expense ratios and illustrative long-term costs"],
    ["liquidity risk", "Distinguish a quoted value from the ability to transact at that value"], ["scenario analysis", "Compare optimistic, baseline and adverse hypothetical assumptions"],
  ]],
  ["Personal Finance", "separate recurring obligations from discretionary spending in invented budgets", [
    ["household budgeting", "Separate rent, utilities and discretionary expenses in an invented monthly ledger"], ["emergency savings", "Compare an illustrative cash buffer with recurring obligations"],
    ["expense tracking", "Categorize fictional transactions and reconcile totals"], ["debt repayment", "Compare repayment order in a hypothetical budget without promising individual outcomes"],
    ["retirement planning", "Compare hypothetical contribution schedules and stated assumptions"], ["financial goals", "Translate a broad financial aim into a measurable fictional target"],
    ["insurance planning", "Compare coverage terms and exclusions in generic sample policies"], ["cash flow", "Trace expected receipts and bills through a month in a simple ledger"],
    ["subscription costs", "Identify recurring charges and distinguish trial periods from ongoing commitments"], ["savings habits", "Compare automatic and manual saving routines in an invented example"],
  ]],
  ["Fintech", "validate transaction states and privacy controls with fictional payment records", [
    ["mobile payments", "Trace authorization, confirmation and reversal in a hypothetical mobile purchase"], ["digital wallets", "Compare the roles of stored payment references and account access"],
    ["open banking", "Map consent and data-sharing boundaries in a fictional integration"], ["fraud detection", "Compare simulated alerts with manually reviewed fictional transactions"],
    ["payment gateways", "Distinguish an authorized payment from a captured or failed payment"], ["identity verification", "Check required identity attributes and minimize retained information"],
    ["financial dashboards", "Reconcile dashboard totals with a small sample ledger"], ["transaction disputes", "Trace the stages of an illustrative dispute and its documented status"],
    ["account aggregation", "Compare account refresh timing and duplicate transaction handling"], ["billing automation", "Check invoices, recurring schedules and recorded payment state in an example"],
  ]],
  ["Climate", "compare observations from similar periods and document uncertainty", [
    ["urban heat island", "Compare shaded and unshaded surface observations at equivalent times"], ["climate adaptation", "Identify vulnerable services and compare reversible adaptation measures"],
    ["rainfall patterns", "Compare seasonal rainfall records with the same observation window"], ["coastal flooding", "Map low-lying areas in a hypothetical scenario and distinguish hazard from exposure"],
    ["heat exposure", "Compare routes with different shade and rest opportunities"], ["carbon accounting", "Define which activities fall inside the accounting boundary"],
    ["seasonal drought", "Compare soil and water observations during similar seasonal periods"], ["local climate records", "Record units, station location and missing observations consistently"],
    ["climate resilience", "Compare service continuity under two explicit hypothetical disruptions"], ["weather variability", "Distinguish short-term fluctuations from a long-term comparison"],
  ]],
  ["Energy", "compare demand profiles and maintenance requirements under explicit assumptions", [
    ["renewable energy storage", "Compare storage duration, charge scheduling and expected demand in a hypothetical system"], ["solar generation", "Compare daylight availability with a proposed generation schedule"],
    ["wind power", "Compare wind observations with turbine operating assumptions"], ["grid balancing", "Compare supply and demand profiles at the same time interval"],
    ["energy efficiency", "Separate estimated energy savings from measured consumption"], ["battery lifecycle", "Compare capacity assumptions over a stated number of fictional use cycles"],
    ["community energy", "Map demand from community facilities and identify scheduling constraints"], ["heat pumps", "Compare building heating demand with equipment operating conditions"],
    ["peak demand", "Identify the highest demand interval in an example load profile"], ["microgrid planning", "Compare local generation, storage and fallback supply under explicit assumptions"],
  ]],
  ["Sustainability", "trace material use and lifecycle boundaries instead of making unsupported green claims", [
    ["circular economy", "Trace a material from use through repair, reuse and eventual disposal"], ["waste reduction", "Compare waste categories and identify avoidable sources"],
    ["repair programs", "Record which components can be repaired and which require replacement"], ["reusable packaging", "Compare reuse cycles, washing requirements and collection arrangements"],
    ["building efficiency", "Compare building operation schedules before attributing energy changes to equipment"], ["water conservation", "Compare water use by activity and identify opportunities for reuse"],
    ["material reuse", "Check compatibility of recovered materials with a proposed application"], ["sustainable procurement", "Compare supplier information using consistent environmental criteria"],
    ["composting", "Record material categories and safe handling conditions for composting"], ["lifecycle assessment", "State the lifecycle stages included in a hypothetical comparison"],
  ]],
  ["Agriculture", "record growing conditions and compare observations across seasons", [
    ["soil moisture", "Compare moisture readings at equivalent depths and times"], ["crop rotation", "Plan a sequence of crops and record the reasons for each transition"],
    ["drip irrigation", "Compare water distribution at different points in a sample irrigation layout"], ["seed selection", "Compare documented seed characteristics with local growing constraints"],
    ["urban farming", "Map available space, sunlight and access in a fictional urban garden"], ["pest monitoring", "Record observations consistently and avoid unsupported treatment recommendations"],
    ["greenhouse design", "Compare ventilation, sunlight and access requirements in a simplified layout"], ["harvest planning", "Map expected harvest periods to storage and transport capacity"],
    ["cover crops", "Compare the timing and intended role of cover crops in a sample plan"], ["soil conservation", "Compare ground cover and slope observations before selecting erosion controls"],
  ]],
  ["Conservation", "record habitat observations and distinguish field notes from population estimates", [
    ["wetland restoration", "Compare water levels and habitat observations across seasons"], ["forest corridors", "Map potential forest connections and identify documented barriers"],
    ["marine habitats", "Compare survey locations using consistent observation methods"], ["wildlife monitoring", "Record observation time and avoid treating absence of a sighting as absence of a species"],
    ["native plants", "Compare flowering periods and habitat suitability for a fictional planting"], ["river restoration", "Record bank condition and compare potential restoration activities"],
    ["protected areas", "Map access boundaries and distinguish visitor rules from habitat objectives"], ["invasive species", "Compare documented observations and refer uncertain identifications to qualified reviewers"],
    ["habitat mapping", "Record habitat categories and the date of each mapped observation"], ["community conservation", "Compare local participation needs with monitoring responsibilities"],
  ]],
  ["Public Health", "focus on accessible services and documented participation without medical claims", [
    ["community wellness", "Compare program attendance and barriers without making claims about treatment outcomes"], ["health communication", "Check whether an informational message is understandable and accessible"],
    ["clinic accessibility", "Compare route, signage and appointment-access barriers in a fictional clinic"], ["public sanitation", "Map public facilities and document maintenance responsibilities"],
    ["vaccination outreach", "Compare outreach channels and access barriers without inventing vaccination outcomes"], ["health literacy", "Check understanding of plain-language service instructions"],
    ["care navigation", "Map appointment and referral steps in a fictional service journey"], ["air quality monitoring", "Compare observation time and location before interpreting readings"],
    ["community surveys", "Compare survey questions with the intended population and note missing responses"], ["emergency preparedness", "Document roles and accessible communication channels in a hypothetical drill"],
  ]],
  ["Nutrition", "compare ingredient labels and distinguish general education from individual medical advice", [
    ["meal planning", "Compare an illustrative weekly plan with available ingredients and schedules"], ["food labels", "Distinguish serving size from the total amount in a package"],
    ["dietary fiber", "Compare fiber values from sample ingredient labels without prescribing intake"], ["seasonal ingredients", "Compare ingredient availability across fictional seasons"],
    ["food storage", "Review storage labels and safe handling instructions for an invented kitchen"], ["community kitchens", "Plan preparation tasks and clearly separate allergen-sensitive steps"],
    ["allergen labeling", "Check sample ingredient and allergen labels for consistency"], ["balanced meals", "Compare illustrative meal components and dietary preferences"],
    ["food waste", "Trace where unused ingredients occur in a hypothetical preparation workflow"], ["school lunches", "Compare meal service schedules and accessibility needs in a fictional school"],
  ]],
  ["Fitness", "compare participation logs and accessible alternatives without prescribing treatment", [
    ["recreation programs", "Compare participation times and available activities in a fictional recreation program"], ["walking routines", "Compare route duration, surface and rest opportunities"],
    ["strength training", "Record a hypothetical training schedule and distinguish load from repetition count"], ["mobility exercises", "Compare accessibility and range-of-motion considerations without prescribing treatment"],
    ["training logs", "Record session duration and perceived effort in an illustrative log"], ["cycling routes", "Compare route surfaces, visibility and access to stopping points"],
    ["fitness accessibility", "Identify facility access barriers and compare alternative equipment arrangements"], ["recovery habits", "Distinguish rest scheduling from individual medical recommendations"],
    ["group activities", "Compare participant preferences and facility constraints for group sessions"], ["exercise scheduling", "Plan activity sessions around available spaces and differing schedules"],
  ]],
  ["Psychology", "distinguish observed behavior from interpretations and avoid diagnosis", [
    ["attention management", "Compare interrupted and uninterrupted work periods in a hypothetical observation log"], ["habit formation", "Identify a cue, a routine and an observable follow-up in an invented example"],
    ["learning motivation", "Compare task choices and reported interest without diagnosing participants"], ["decision making", "Separate stated options, criteria and assumptions in a hypothetical decision"],
    ["social support", "Map available support channels and respect participant privacy"], ["workplace wellbeing", "Compare reported workplace barriers with documented schedule constraints"],
    ["memory strategies", "Compare recall practice with rereading in a small invented learning example"], ["stress awareness", "Distinguish self-reported experiences from clinical conclusions"],
    ["communication skills", "Compare examples of clear requests and ambiguous responses"], ["goal setting", "Define a specific action and review point for a fictional goal"],
  ]],
  ["Lifestyle", "compare practical routines and respect different schedules and preferences", [
    ["daily organization", "Compare a daily task list with actual available time"], ["home maintenance", "Map recurring maintenance tasks and assign a clear owner"],
    ["digital habits", "Compare notification settings and intended device-use routines"], ["weekly planning", "Prioritize tasks using a fictional weekly calendar"],
    ["shared households", "Compare household responsibilities with agreed handover expectations"], ["personal routines", "Record a routine and identify where an interruption changes the plan"],
    ["decluttering", "Compare storage needs and distinguish useful items from unused duplicates"], ["time budgeting", "Allocate time blocks and record scheduling conflicts"],
    ["community gardening", "Map garden tasks around seasonal requirements and available volunteers"], ["creative hobbies", "Compare practice materials and available time for an invented creative project"],
  ]],
  ["Education", "compare learning objectives with student questions and feedback", [
    ["classroom projects", "Compare a project brief with its learning objectives and feedback criteria"], ["peer feedback", "Compare specific observations with vague praise in sample feedback"],
    ["assessment rubrics", "Check whether rubric criteria describe observable work"], ["inclusive teaching", "Review classroom activities for accessible participation alternatives"],
    ["lesson planning", "Map lesson activities to a stated objective and review questions"], ["remote learning", "Compare asynchronous and synchronous tasks using access constraints"],
    ["curriculum design", "Map a sequence of topics to prerequisite knowledge"], ["student engagement", "Compare participation patterns without inferring student motivation from a single measure"],
    ["project based learning", "Compare a project deliverable with its learning objectives"], ["formative assessment", "Use a short check for understanding to inform the next teaching step"],
  ]],
  ["Language Learning", "practice vocabulary in different contexts and record recurring mistakes", [
    ["spaced repetition", "Compare review intervals for a set of fictional vocabulary items"], ["pronunciation practice", "Record a target sound and compare learner practice with a reference"],
    ["conversation skills", "Compare conversation prompts for everyday tasks and clarification"], ["reading comprehension", "Identify main ideas and supporting details in an original short passage"],
    ["writing feedback", "Compare revision comments with the writer's stated objective"], ["listening exercises", "Compare comprehension after two listening exercises with the same topic"],
    ["vocabulary notebooks", "Group new words by context and record example sentences"], ["translation practice", "Compare two possible renderings and explain the relevant context"],
    ["grammar patterns", "Compare sentence examples that illustrate the same grammatical construction"], ["language exchange", "Plan turn taking and feedback in a fictional language exchange"],
  ]],
  ["Research", "record methods, limitations and reproducible procedures without invented findings", [
    ["research design", "Define the research question and distinguish exploratory from confirmatory procedures"], ["literature reviews", "Compare inclusion criteria and record why sources are relevant"],
    ["data collection", "Document a data dictionary and specify how missing entries are handled"], ["survey methods", "Compare question wording and identify potential response bias"],
    ["replication studies", "Record a reproducible procedure and compare assumptions with the original design"], ["qualitative interviews", "Compare an interview guide with the intended research question"],
    ["research ethics", "Identify consent, privacy and data-retention requirements"], ["sampling bias", "Compare the sample frame with the population of interest"],
    ["data documentation", "Record variable definitions, units and provenance in a data dictionary"], ["peer review", "Separate methodological feedback from a claim about the results"],
  ]],
  ["Libraries", "compare catalog terms and evaluate discovery using representative user questions", [
    ["catalog discovery", "Compare alternative catalog terms for the same representative user question"], ["subject headings", "Map a sample item to descriptive headings and note ambiguous terms"],
    ["digital archives", "Compare file metadata and preservation formats for an invented collection"], ["collection management", "Track acquisition and withdrawal decisions using a sample inventory"],
    ["library accessibility", "Check signage, catalog access and navigation barriers"], ["reading programs", "Compare program schedules with intended audience availability"],
    ["metadata quality", "Check completeness and consistency of sample metadata fields"], ["reference services", "Trace a representative information request from question to source selection"],
    ["information literacy", "Compare source evaluation criteria using invented reference examples"], ["document preservation", "Compare storage and access copies and record preservation prerequisites"],
  ]],
  ["Career Development", "identify transferable skills and compare realistic practice exercises", [
    ["interview preparation", "Compare an example interview question with a concise evidence-based response"], ["portfolio projects", "Describe a portfolio artifact, its purpose and reproducible setup steps"],
    ["technical writing", "Compare a procedural explanation with an example and expected result"], ["mentorship", "Define a practice objective and schedule a useful feedback conversation"],
    ["career transitions", "Map transferable skills to a fictional role requirement"], ["skill assessment", "Compare a self-assessment with an observable practice task"],
    ["professional networking", "Plan a professional introduction that respects consent and context"], ["workplace communication", "Compare written instructions with the information needed to complete a task"],
    ["learning plans", "Set a practice sequence with a clear review point"], ["resume review", "Compare a sample resume statement with the evidence supporting it"],
  ]],
  ["Art", "describe materials, composition and visitor interpretation rather than assigning one meaning", [
    ["public murals", "Compare composition and community feedback for a fictional mural"], ["watercolor techniques", "Compare wash techniques on small labeled paper samples"],
    ["sculpture exhibits", "Describe scale and placement in an invented exhibition"], ["visual composition", "Compare focal points, balance and negative space"],
    ["art conservation", "Record materials and avoid unsupported restoration recommendations"], ["community exhibitions", "Compare exhibit labels with visitor interpretation questions"],
    ["printmaking", "Compare print textures and record the intended process"], ["color theory", "Compare palette relationships in an original color study"],
    ["installation art", "Map visitor movement around a proposed installation"], ["museum labels", "Compare label length and clarity for different audiences"],
  ]],
  ["Music", "record rehearsal choices and compare listening observations", [
    ["ensemble rehearsal", "Record timing cues and compare two rehearsal approaches"], ["rhythm practice", "Compare a rhythmic pattern at slower and faster practice tempos"],
    ["song arrangement", "Compare instrument roles across sections of an original arrangement"], ["music notation", "Check note values and measure boundaries in an original exercise"],
    ["acoustic design", "Compare room layout and recorded listening observations"], ["instrument maintenance", "Document routine checks and consult appropriate repair guidance"],
    ["recording sessions", "Record input levels and take notes in an invented session"], ["choral singing", "Compare entrances and phrasing using an original vocal exercise"],
    ["sound mixing", "Compare relative levels and clarity in a fictional multitrack example"], ["music education", "Map a practice exercise to a stated learning objective"],
  ]],
  ["Cinema", "analyze fictional scenes and explain editing choices without reproducing protected scripts", [
    ["film editing", "Compare two edit sequences using the same original fictional footage"], ["storyboarding", "Map a scene into shots and identify continuity requirements"],
    ["cinematography", "Compare framing and camera movement in an invented scene"], ["sound design", "Compare dialogue, ambient sound and effects in an original exercise"],
    ["documentary planning", "Distinguish interview plans from unsupported documentary claims"], ["screenwriting", "Compare scene objectives and conflict in an original fictional outline"],
    ["lighting setups", "Compare key and fill light positions in a hypothetical setup"], ["visual storytelling", "Identify which visual details convey information without dialogue"],
    ["film festivals", "Compare submission requirements and scheduling for a fictional event"], ["production scheduling", "Map crew tasks and dependencies in an invented shooting schedule"],
  ]],
  ["Literature", "compare narrative techniques using original fictional examples", [
    ["short fiction", "Compare the opening and ending of two original short fictional scenes"], ["character development", "Describe a character's choices and the consequences within an invented plot"],
    ["narrative voice", "Compare first-person and third-person versions of an original paragraph"], ["literary themes", "Identify recurring ideas and distinguish interpretation from plot description"],
    ["poetry workshops", "Compare imagery and rhythm in original practice verses"], ["story structure", "Map a fictional narrative's sequence of conflict and resolution"],
    ["reading groups", "Prepare discussion prompts that invite evidence from a selected reading"], ["creative nonfiction", "Distinguish documented observations from invented illustrative passages"],
    ["editorial revision", "Compare a draft and revised passage with a clear editing objective"], ["world building", "Map the rules and constraints of an original fictional setting"],
  ]],
  ["Photography", "compare exposure settings, composition and consent considerations", [
    ["street photography", "Compare framing options while respecting privacy and consent"], ["portrait lighting", "Compare lighting direction and shadow shape in a controlled portrait setup"],
    ["landscape composition", "Compare foreground and background relationships in an original scene"], ["image editing", "Record adjustments and distinguish editing choices from the original capture"],
    ["camera exposure", "Compare shutter speed, aperture and sensitivity under stated conditions"], ["macro photography", "Compare focus distance and depth of field using a small object"],
    ["photo archives", "Check metadata and file organization for an invented collection"], ["color management", "Compare display conditions and a consistent color reference"],
    ["documentary photography", "Distinguish recorded context from a photographer's interpretation"], ["visual framing", "Compare cropping choices and the placement of a subject"],
  ]],
  ["Transportation", "compare route accessibility, travel times and operational constraints", [
    ["public transit", "Compare service frequency, walking distance and station access"], ["bicycle networks", "Map bicycle connections and identify gaps in a hypothetical route"],
    ["pedestrian safety", "Compare crossing locations, visibility and pedestrian access"], ["rail schedules", "Compare timetable intervals and transfer opportunities"],
    ["traffic planning", "Map conflict points and compare proposed changes under stated constraints"], ["freight logistics", "Trace a fictional shipment across transport modes and handovers"],
    ["bus connections", "Compare route timing and transfer buffers using a sample schedule"], ["station accessibility", "Check ramps, signage and alternative access paths"],
    ["route mapping", "Compare route maps with observed access restrictions"], ["transport demand", "Separate peak and off-peak demand in a hypothetical service plan"],
  ]],
  ["Urban Planning", "compare land use, accessibility and community feedback", [
    ["walkable neighborhoods", "Compare walking connections and service access in a simplified neighborhood map"], ["public spaces", "Compare seating, shade and circulation in an invented public square"],
    ["mixed use development", "Map different uses and compare their access requirements"], ["urban shade planning", "Compare shade coverage at similar times in a hypothetical streetscape"],
    ["housing design", "Compare layout alternatives with explicit household needs"], ["street trees", "Map tree locations and record maintenance considerations"],
    ["community consultation", "Compare feedback from affected fictional groups and document unresolved issues"], ["neighborhood services", "Map service locations and identify barriers to access"],
    ["urban drainage", "Compare runoff paths and maintenance access in a simplified plan"], ["zoning proposals", "Compare proposed land-use categories with stated planning objectives"],
  ]],
  ["Architecture", "review design constraints, material choices and occupant needs", [
    ["building layouts", "Compare room adjacencies and circulation in an illustrative floor plan"], ["passive design", "Compare orientation, ventilation and shading assumptions"],
    ["accessible entrances", "Check approach routes, doorway clearance and signage in an invented building"], ["daylight planning", "Compare window locations and daylight access for different activities"],
    ["adaptive reuse", "Identify existing building constraints and compare reuse options"], ["modular construction", "Compare assembly sequences and transport constraints in a sample design"],
    ["public buildings", "Map visitor access and service circulation in a fictional public building"], ["interior acoustics", "Compare sound reflection and intended room activities"],
    ["material selection", "Compare maintenance, durability and suitability of labeled material samples"], ["building envelopes", "Map the roles of insulation, weather protection and air-control layers"],
  ]],
  ["Public Policy", "compare policy alternatives, affected groups and implementation constraints", [
    ["public consultation", "Compare consultation questions with the affected fictional groups"], ["service delivery", "Map a service request from intake to completion and identify handoffs"],
    ["budget transparency", "Compare budget categories with documented expenditure in an example"], ["community programs", "Define program objectives and distinguish participation from outcomes"],
    ["policy evaluation", "Compare evaluation criteria with the policy's stated objective"], ["municipal planning", "Map responsibilities and dependencies in a hypothetical municipal project"],
    ["public procurement", "Compare selection criteria and document assumptions in an invented procurement"], ["accessibility standards", "Check proposed access requirements against representative use cases"],
    ["civic participation", "Compare channels for submitting comments and accessing meeting information"], ["regulatory review", "Distinguish a proposed rule from the procedure used to review it"],
  ]],
  ["Community", "record participant feedback and make responsibilities visible", [
    ["volunteer coordination", "Map volunteer tasks, schedules and handover responsibilities"], ["neighborhood events", "Compare event layouts, capacity and accessibility needs"],
    ["community centers", "Compare room bookings and community access requirements"], ["mutual aid", "Identify requests and available resources while respecting privacy"],
    ["local markets", "Map stall locations, opening times and visitor access in an invented market"], ["shared spaces", "Compare shared-space rules and responsibility for maintenance"],
    ["community workshops", "Plan a workshop around participant questions and accessible materials"], ["youth programs", "Compare activity schedules and support requirements for fictional participants"],
    ["public information", "Check whether an informational notice states actions and contact channels clearly"], ["community partnerships", "Map responsibilities and expected contributions across fictional partner groups"],
  ]],
  ["Travel", "compare route options, accessibility and seasonal constraints in fictional destinations", [
    ["walking itineraries", "Compare route distance, surface and rest stops in a fictional itinerary"], ["rail journeys", "Compare sample train connections and transfer buffers"],
    ["museum visits", "Compare exhibit interests, access and opening schedules in an invented visit"], ["coastal routes", "Map route segments and record hypothetical seasonal closures"],
    ["travel budgeting", "Separate transport, accommodation and incidental costs in a fictional trip"], ["accessible tourism", "Compare accessible route and accommodation features without assuming individual needs"],
    ["local food trails", "Compare locations, food preferences and route timing in an invented itinerary"], ["heritage walks", "Map stops and distinguish documented site information from fictional descriptions"],
    ["weekend trips", "Compare alternative schedules with available travel time"], ["travel planning", "Prepare a flexible itinerary with explicit booking and transport assumptions"],
  ]],
  ["Geography", "compare map layers, observations and the limitations of spatial records", [
    ["neighborhood mapping", "Compare map symbols and update an outdated landmark observation"], ["landform surveys", "Record elevation and landform observations using consistent units"],
    ["river basins", "Map tributaries and distinguish a watershed boundary from a municipal boundary"], ["coastal geography", "Compare shoreline features using a stated observation period"],
    ["spatial data", "Compare coordinate systems and the precision of spatial records"], ["map projections", "Compare how alternative projections represent area and shape"],
    ["population maps", "Distinguish counts from rates in an illustrative population map"], ["land use mapping", "Compare land-use classifications across two hypothetical map layers"],
    ["geographic information systems", "Combine sample layers and check their coordinate references"], ["field surveys", "Document survey location, date and observation method"],
  ]],
  ["Sports", "compare scheduling, participation and equipment availability", [
    ["community sports", "Compare practice availability and facility access for an invented sports group"], ["facility bookings", "Identify overlapping reservations in a fictional booking calendar"],
    ["team practice", "Plan drills around available time and equipment constraints"], ["tournament planning", "Map fixtures, rest periods and venue capacity in a fictional tournament"],
    ["sports analytics", "Compare sample match statistics with their definitions and missing values"], ["match preparation", "Identify preparation tasks and document responsibility in an invented schedule"],
    ["equipment management", "Track equipment condition and availability in a sample inventory"], ["youth leagues", "Compare age-appropriate scheduling and participation requirements"],
    ["training schedules", "Compare session schedules with facility and participant availability"], ["spectator accessibility", "Check entry routes, seating and information access for fictional spectators"],
  ]],
  ["Outdoor Recreation", "document trail conditions and accessibility before recommending routes", [
    ["trail maintenance", "Record surface condition, drainage and maintenance responsibilities"], ["hiking routes", "Compare route distance, slope and known access limitations"],
    ["campground planning", "Map campsite facilities and distinguish reservation rules from visitor guidance"], ["nature walks", "Compare observation routes and record seasonal conditions"],
    ["outdoor safety", "Review preparation, communication and weather considerations in an invented activity"], ["park accessibility", "Check paths, facilities and alternative access routes"],
    ["trail signage", "Compare sign placement and clarity at hypothetical trail intersections"], ["wildlife observation", "Record observation distance and avoid disturbing fictional wildlife"],
    ["cycling trails", "Compare surfaces, crossing points and route alternatives"], ["visitor management", "Compare visitor flow and maintenance requirements in an invented park"],
  ]],
  ["Hospitality", "compare guest feedback, service procedures and accessibility needs", [
    ["hotel operations", "Map check-in, room readiness and service handover in a fictional hotel"], ["guest check in", "Compare arrival information with the steps required to complete registration"],
    ["restaurant service", "Map ordering, preparation and delivery responsibilities in a fictional service exercise"], ["event venues", "Compare venue capacity, access and setup requirements for an invented event"],
    ["room accessibility", "Check room entry, circulation and communication features in a sample layout"], ["reservation systems", "Trace booking, modification and cancellation states in a hypothetical system"],
    ["menu planning", "Compare ingredient availability and stated dietary or allergen information"], ["housekeeping schedules", "Compare room schedules and handover priorities under a fictional occupancy plan"],
    ["guest feedback", "Categorize feedback and distinguish service issues from preferences"], ["visitor information", "Compare information about opening times, access and transport in an invented visitor guide"],
  ]],
];

const settings = [
  "Northbridge", "Cedar Hollow", "Maple Crossing", "Harborfield", "Silver Meadow",
  "River Lantern", "Juniper Vale", "Willow Reach", "Stonehaven", "Fern Harbor"
];
const scenarios = [
  ["a first pilot with limited staff", "identify the smallest useful trial and record the initial conditions"],
  ["a recurring service interruption", "compare the incident record with the expected operating procedure"],
  ["a handover to new participants", "make ownership and the handover checklist explicit"],
  ["a constrained budget", "compare alternatives using the same stated resource assumptions"],
  ["an accessibility review", "include participants with different access needs and check the relevant barriers"],
  ["a change in seasonal demand", "compare periods with similar conditions and note important differences"],
  ["an incomplete record", "identify missing observations rather than guessing the missing values"],
  ["a collaborative workshop", "invite competing proposals and record why each option was accepted or rejected"],
  ["a follow-up after a small change", "compare before and after records without claiming a causal result"],
  ["a proposed expansion", "identify dependencies, limits and a reversible next step"]
];
const formats = [
  ["Tutorial", "A worked example", "Start with a small fixture or observation and record the expected outcome. Walk through each step before adding another variable."],
  ["Report", "A fictional editorial report", "The scenario follows an initial proposal, questions from participants and the next decision. The report separates what the group plans from what it can actually establish."],
  ["Research note", "A hypothetical research summary", "Define the question, the unit of observation and the comparison conditions. Record what would count as evidence against the initial assumption."],
  ["Case study", "An invented case study", "Describe the starting constraint, the chosen approach and the alternative that was considered. The case does not invent measured outcomes."],
  ["Editorial", "An opinion-style fictional editorial", "Consider why the obvious solution may not be the best choice. Explain the trade-off and offer a counterargument before reaching a tentative position."],
  ["Guide", "A practical planning guide", "Prepare a checklist of prerequisites, a sequence of actions and a stopping condition. Include a way to verify that each action was completed."],
  ["Q&A", "A fictional question and answer", "Question: What should the participants check first? Answer: agree on the objective, inspect the relevant records and ask which assumption would change the decision."],
  ["Comparison", "A hypothetical comparative review", "Describe two approaches using the same criteria. Separate the cost of starting from the cost of maintaining a process and explain where either comparison may be incomplete."]
];
const formatSchedule = [0,0,0,0,1,1,1,2,2,2,3,3,3,4,4,5,5,6,6,7];
const firstNames = ["Avery","Briar","Cameron","Devon","Ellis","Finley","Gray","Hayden","Indigo","Jules","Kai","Lane","Morgan","Nico","Oakley","Parker","Quinn","Reese","Sage","Taylor","Arden","Rowan","River","Skyler","Wren"];
const lastNames = ["Alderbrook","Birchvale","Cloudmere","Dawnfield","Embercrest","Fernridge","Glenshore","Holloway","Ivorybrook","Juniperford","Kestrelwood","Larkvale","Mossbridge","Northmere","Oakfield","Pinehurst","Quartzwell","Rosebank","Silverwood","Thornvale"];
const commentCounts = [0,0,1,1,2,3,4,6,9,14]; // 40 per ten articles, including zero-comment articles.
const commentPrompts = [
  "What evidence would change the initial conclusion?",
  "Could the participants document one unsuccessful attempt?",
  "The alternative proposal deserves a clearer comparison.",
  "A smaller trial might make the review easier to repeat.",
  "How would the approach work with fewer resources?",
  "The discussion should distinguish observations from assumptions.",
  "I would like a checklist for the next review.",
  "Could the group explain which constraints matter most?",
  "The example would benefit from another perspective.",
  "How should the team record an unexpected outcome?",
  "The limitations are important for interpreting the scenario.",
  "A follow-up could compare the original and revised plans.",
  "Which part of the process requires the most preparation?",
  "The proposed decision should include a clear stopping condition."
];
const expectedCounts = { articles: 5000, authors: 500, categories: 50, comments: 20000,
  authorships: 7000, articles_categories: 10000 };

function generate(outputDirectory) {
  if (!outputDirectory || !path.isAbsolute(outputDirectory)) throw Error("Supply an absolute empty output directory");

  if (fs.readdirSync(outputDirectory).length) throw Error("Output directory must be empty");

  let randomState = 20261214;

  function randomInteger(limit) {
    randomState ^= randomState << 13;
    randomState ^= randomState >>> 17;
    randomState ^= randomState << 5;

    return (randomState >>> 0) % limit;
  }

  const authors = firstNames
    .flatMap(firstName => lastNames.map(lastName => ({ first_name: firstName, last_name: lastName })))
    .map((author, authorIndex) => ({ id: authorIndex + 1, ...author }));
  const categories = catalog.map(([categoryName], categoryIndex) => ({ id: categoryIndex + 1, title: categoryName }));
  const articles = [], comments = [], authorships = [], articleCategories = [];

  for (const [categoryIndex, [categoryName, reviewMethod, subjects]] of catalog.entries()) {
    if (subjects.length !== 10 || new Set(subjects.map(([subject]) => subject)).size !== 10) {
      throw Error("Invalid topic catalog");
    }

    for (const [subjectIndex, [subject, subjectDetail]] of subjects.entries()) {
      const [relatedSubject] = subjects[(subjectIndex + 3) % subjects.length];
      const commentOffset = randomInteger(commentCounts.length);

      for (const [scenarioIndex, [constraint, nextStep]] of scenarios.entries()) {
        const articleId = articles.length + 1;
        const place = settings[(scenarioIndex + subjectIndex) % settings.length];
        const formatIndex = formatSchedule[(articleId - 1) % formatSchedule.length];
        const [format, introduction, formatBody] = formats[formatIndex];
        const displaySubject = subject[0].toUpperCase() + subject.slice(1);
        const titlePatterns = [
          `${displaySubject}: a practical tutorial from ${place}`,
          `${displaySubject} in ${place}: a fictional report`,
          `Research note from ${place}: ${subject}`,
          `${place} case study: ${subject}`,
          `Editorial: Rethinking ${subject} in ${place}`,
          `A guide to ${subject} in ${place}`,
          `Questions about ${subject}: a Q&A from ${place}`,
          `Comparing approaches to ${subject} in ${place}`
        ];
        const title = titlePatterns[formatIndex];
        const abstract = `${introduction} about ${subject} in ${place}, where the participants face ${constraint}. The exercise asks participants to ${subjectDetail[0].toLowerCase()}${subjectDetail.slice(1)}. The discussion relates this to ${relatedSubject} and explains what evidence would support a decision. This is a fictional demonstration, not a factual report.`;
        const content = [
          `In the invented setting of ${place}, the participants examine ${subject} during ${constraint}. The first exercise is concrete: \${subjectDetail[0].toLowerCase()}\${subjectDetail.slice(1)}. Their objective is to clarify which decisions can be made from the available information and which require further investigation. A related question concerns ${relatedSubject}; the two issues should be considered separately before drawing a connection between them.`,
          `${formatBody} For this ${categoryName.toLowerCase()} exercise, the proposed method is to ${reviewMethod}. The participants agree to describe the inputs, the expected result and the conditions under which a comparison would no longer be valid. They also retain the original notes so a later reviewer can understand the reasoning.`,
          `The constraint changes the practical decision: ${nextStep}. A second option is to postpone the broader change and investigate ${relatedSubject} with a narrower scope. Compare these options in terms of effort, accessibility and the information that each would produce. The exercise should record any disagreement rather than present a single opinion as a measured result.`,
          `For the next session, ask which part of ${subject} remains uncertain, what would invalidate the proposed approach, and who is responsible for documenting the result. A useful review should be understandable to someone who did not attend the original discussion. All people, places and circumstances in this example are fictional; no real event or outcome is reported.`
        ].join("\n\n");
        const publicationDate = new Date(Date.UTC(2020, 0, 1) + randomInteger(2540) * 86400000).toISOString().slice(0, 10);
        const shares = Math.floor((randomInteger(1000) / 1000) ** 3 * 12000);
        articles.push({ id: articleId, title, abstract, content, published_on: publicationDate, shares,
          url: "https://example.invalid/demo/articles/" + articleId });

        const authorId = categoryIndex * 10 + (subjectIndex + scenarioIndex) % 10 + 1;
        authorships.push({ article_id: articleId, author_id: authorId });

        if (articleId % 5 < 2) {
          const coauthorId = categoryIndex * 10 + (subjectIndex + scenarioIndex + 3) % 10 + 1;
          authorships.push({ article_id: articleId, author_id: coauthorId });
        }

        const groupStart = Math.floor(categoryIndex / 5) * 5;
        const relatedCategoryId = groupStart + (categoryIndex % 5 + 1 + subjectIndex % 4) % 5 + 1;
        articleCategories.push({ article_id: articleId, category_id: categoryIndex + 1 },
          { article_id: articleId, category_id: relatedCategoryId });

        const commentCount = commentCounts[(scenarioIndex + commentOffset) % commentCounts.length];

        for (let commentIndex = 0; commentIndex < commentCount; commentIndex++) {
          const commentId = comments.length + 1;
          const remark = commentPrompts[commentIndex];
          const body = `${remark} In this ${format.toLowerCase()} about ${subject} in ${place}, I would also consider ${relatedSubject}.`;
          comments.push({ id: commentId, article_id: articleId, body,
            user: "Demo Reader " + String(randomInteger(2200) + 1).padStart(4, "0"),
            user_location: "Fictional " + settings[randomInteger(settings.length)],
            stars: [1,2,3,3,4,4,4,5,5,5][randomInteger(10)], pick: randomInteger(25) === 0 });
        }
      }
    }
  }

  const records = { articles, authors, categories, comments, authorships, articles_categories: articleCategories };

  for (const [name, expectedCount] of Object.entries(expectedCounts)) {
    if (records[name].length !== expectedCount) throw Error("Unexpected dataset count: " + name);
  }

  function writeJsonLines(fileName, rows) {
    const content = rows.map(row => JSON.stringify(row)).join("\n") + "\n";
    fs.writeFileSync(path.join(outputDirectory, fileName), content, { flag: "wx" });
  }

  function writeCsv(fileName, rows, columns) {
    const header = columns.join(",");
    const dataRows = rows.map(row => columns.map(column => row[column]).join(","));
    fs.writeFileSync(path.join(outputDirectory, fileName), [header, ...dataRows].join("\n") + "\n", { flag: "wx" });
  }

  writeJsonLines("articles.jsonl", articles);
  writeJsonLines("comments.jsonl", comments);
  writeCsv("authors.csv", authors, ["id", "first_name", "last_name"]);
  writeCsv("categories.csv", categories, ["id", "title"]);
  writeCsv("authorships.csv", authorships, ["article_id", "author_id"]);
  writeCsv("articles_categories.csv", articleCategories, ["article_id", "category_id"]);

  return Object.fromEntries(Object.entries(records).map(([name, rows]) => [name, rows.length]));
}

module.exports = generate;

if (require.main === module) {
  const args = process.argv.slice(2);

  if (args.length > 1 || (!args.length && process.env.NODE_ENV === "production")) {
    throw Error("Supply an absolute empty output directory in production; local default: datasets/synthetic/generated");
  }

  const outputDirectory = args[0] || path.resolve("datasets/synthetic/generated");

  if (!args.length) {
    fs.mkdirSync(path.dirname(outputDirectory), { recursive: true, mode: 0o700 });
    fs.mkdirSync(outputDirectory, { mode: 0o700 });
  }

  console.log(JSON.stringify(generate(outputDirectory)));
}
