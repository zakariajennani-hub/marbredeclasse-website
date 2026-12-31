// Sales target cycles run from the 18th to the 17th, Morocco time.
// Launch exception: the first previous cycle was November 17 – December 17, 2026.
const dayInMorocco=date=>new Intl.DateTimeFormat("en-CA",{
  timeZone:"Africa/Casablanca",year:"numeric",month:"2-digit",day:"2-digit"
}).format(date);
const pad=n=>String(n).padStart(2,"0");
export const moroccoBusinessDay=()=>dayInMorocco(new Date());
export const moroccoDateOf=value=>dayInMorocco(new Date(value));
export function salesCycleForDay(day){
  const [year,month,date]=String(day).slice(0,10).split("-").map(Number);
  if(!year||!month||!date)throw Error("Invalid sales cycle date");
  const beginning=new Date(Date.UTC(year,month-1,date>=18?18:-13));
  // On the 1st to 17th, the start is the 18th of the prior month.
  const startYear=beginning.getUTCFullYear(),startMonth=beginning.getUTCMonth()+1;
  const end=new Date(Date.UTC(startYear,startMonth,17));
  return {start:`${startYear}-${pad(startMonth)}-18`,
    end:`${end.getUTCFullYear()}-${pad(end.getUTCMonth()+1)}-17`};
}
export function saleCycleStart(quote){
  if(quote.crm_sales_cycle_start)return String(quote.crm_sales_cycle_start).slice(0,10);
  if(!quote.sale_date)return null;
  const day=dayInMorocco(new Date(quote.sale_date));
  if(day>="2026-11-17"&&day<="2026-12-17")return "2026-11-17";
  return salesCycleForDay(day).start;
}
export function salesCycleForToday(){return salesCycleForDay(moroccoBusinessDay());}
