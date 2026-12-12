import { expect,test } from "bun:test";
import {keepPendingNativeStart} from "../src/mod/features/transition-engine/native-start";

test("late CLASSIC or zero-offset DJ can retain an already assigned native request",()=>{
  expect(keepPendingNativeStart(true,"old","new",false,false)).toBe(true);
});
test("no preservation on unassigned source, native error, end, or an intentional offset",()=>{
  const rows: Array<[boolean,string,string,boolean,boolean]> = [[true,"old","old",false,false],[true,"","",false,false],
    [true,"old","new",true,false],[true,"old","new",false,true],[false,"old","new",false,false]];
  for(const entry of rows) expect(keepPendingNativeStart(...entry)).toBe(false);
});
